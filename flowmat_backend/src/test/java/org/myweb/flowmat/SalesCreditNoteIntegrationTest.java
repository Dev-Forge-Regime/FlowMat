package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * Credit notes for customer returns (docs/architecture/adr/ADR-070-sales-credit-notes.md), in a project of its own: returns that
 * came back for good are taken off their invoice at its prices, up to what is still owed; the invoice, the receivables and the
 * payments see the lower balance; the journal and the tax export show the amendment; a credited return or its invoice is not
 * cancelled while the credit note stands.
 */
@AutoConfigureMockMvc
class SalesCreditNoteIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private ProjectCalendarQuery calendar;

    @Test
    void returnsAreTakenOffTheInvoiceUpToWhatIsOwed() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(post("/projects"), Map.of("projectName", "Credit " + tag, "ownerId", DEMO_OWNER), 200).path("projectId").asText();
        LocalDate today = calendar.today(project);
        call(put("/billing-profiles/" + project), new HashMap<>(Map.of("companyName", "Mill Works " + tag, "businessNumber", "123-45-67891")), 200);
        String bakery = call(post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag, "customer", true,
            "businessNumber", "220-81-62517"), 200).path("partnerId").asText();
        String bread = call(post("/items"), Map.of("projectId", project, "itemCode", "CN-BREAD-" + tag, "itemName", "bread",
            "itemType", "finished_good", "unitId", "unit_ea", "lotManageYn", "N"), 200).path("itemId").asText();
        String shelf = call(post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 20, "location", "FG"), 200)
            .path("inventoryId").asText();
        JsonNode order = call(post("/sales-orders"), Map.of("projectId", project, "partnerId", bakery, "orderDate", today.toString(),
            "lines", List.of(Map.of("itemId", bread, "quantity", 8, "unitPrice", 1000))), 200);
        String orderId = order.path("salesOrderId").asText();
        call(post("/sales-orders/" + orderId + "/confirm"), Map.of("expectedVersion", 0), 200);
        JsonNode shipment = call(post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", today.toString(),
            "requestId", "cn-" + UUID.randomUUID(), "lines", List.of(Map.of("orderLineId", order.path("lines").get(0).path("lineId").asText(),
                "inventoryId", shelf, "quantity", 8))), 200);
        String shipmentLine = shipment.path("lines").get(0).path("lineId").asText();
        // 8,000 + 800 tax.
        String invoice = call(post("/sales-invoices"), Map.of("projectId", project, "partnerId", bakery,
            "shipmentIds", List.of(shipment.path("shipmentId").asText()), "issueDate", today.toString(), "taxType", "taxable",
            "requestId", UUID.randomUUID().toString()), 200).path("invoiceId").asText();

        // 2 came back for good, 1 to be sent again: only the 2 can be credited.
        String kept = back(shipmentLine, "2", today, false);
        String resent = back(shipmentLine, "1", today, true);
        JsonNode candidates = call(get("/sales-invoices/" + invoice + "/credit-candidates"), null, 200);
        assertEquals(1, candidates.size(), candidates.toString());
        assertEquals(kept, candidates.get(0).path("returnId").asText());
        assertDecimal("2000", candidates.get(0).path("supplyAmount"));

        // Refused: no reason, a return sent again, before the invoice.
        call(post("/sales-credit-notes"), credit(invoice, List.of(kept), today, null), 400);
        call(post("/sales-credit-notes"), credit(invoice, List.of(resent), today, "Returned"), 409);
        call(post("/sales-credit-notes"), credit(invoice, List.of(kept), today.minusDays(1), "Returned"), 400);

        // Issued: 2,000 + 200 off; once even when sent again; the invoice and the receivables owe 6,600.
        Map<String, Object> first = credit(invoice, List.of(kept), today, "Torn bags");
        JsonNode note = call(post("/sales-credit-notes"), first, 200);
        assertEquals("CN-0001", note.path("creditNumber").asText());
        assertDecimal("2000", note.path("supplyAmount"));
        assertDecimal("200", note.path("taxAmount"));
        assertDecimal("2200", note.path("totalAmount"));
        call(post("/sales-credit-notes"), first, 200);
        call(post("/sales-credit-notes"), credit(invoice, List.of(kept), today, "Again"), 409);
        JsonNode billed = call(get("/sales-invoices/" + invoice), null, 200);
        assertDecimal("2200", billed.path("creditedAmount"));
        assertDecimal("6600", billed.path("balance"));
        JsonNode owed = call(get("/receivables").param("projectId", project), null, 200).get(0);
        assertDecimal("6600", owed.path("invoiced"));
        assertDecimal("6600", owed.path("balance"));
        // The month's sales are less what came back.
        assertDecimal("6000", call(get("/sales-invoices/supply-totals").param("projectId", project).param("from", today.toString())
            .param("to", today.toString()), null, 200).path("supplyAmount"));

        // While it stands, neither the return nor the invoice is cancelled.
        call(post("/sales-returns/" + kept + "/cancel"), Map.of("reason", "Oops"), 409);
        call(post("/sales-invoices/" + invoice + "/cancel"), Map.of("reason", "Oops"), 409);

        // A payment fills only what is owed; then another return cannot be credited, as nothing is owed to take it off.
        JsonNode paid = call(post("/customer-payments"), Map.of("projectId", project, "partnerId", bakery, "receivedOn", today.toString(),
            "amount", new BigDecimal("7000"), "method", "bank_transfer", "requestId", UUID.randomUUID().toString()), 200);
        assertDecimal("6600", paid.path("allocated"));
        assertDecimal("400", paid.path("unapplied"));
        String late = back(shipmentLine, "1", today, false);
        call(post("/sales-credit-notes"), credit(invoice, List.of(late), today, "Late find"), 409);

        // The journal reverses the sale and its tax against what was owed; the tax export lists the amendment in minus amounts.
        String journal = text(get("/accounting-export").param("projectId", project).param("from", today.toString()).param("to", today.toString()));
        assertTrue(journal.contains("CN-0001,sales_credit,1,401,매출,2000,0"), journal);
        assertTrue(journal.contains("CN-0001,sales_credit,2,255,부가세예수금,200,0"), journal);
        assertTrue(journal.contains("CN-0001,sales_credit,3,108,외상매출금,0,2200"), journal);
        String tax = text(get("/sales-invoices/tax-export").param("projectId", project).param("from", today.toString()).param("to", today.toString()));
        assertTrue(tax.contains("-2000,-200,-2200"), tax);
        assertTrue(tax.contains("Amends INV-0001 (returned goods): Torn bags"), tax);

        // Cancelled: the invoice is owed again in full less the 6,600 put on it, and the return can be cancelled.
        call(post("/sales-credit-notes/" + note.path("creditNoteId").asText() + "/cancel"), Map.of("reason", "Wrong price"), 200);
        assertDecimal("8000", call(get("/sales-invoices/supply-totals").param("projectId", project).param("from", today.toString())
            .param("to", today.toString()), null, 200).path("supplyAmount"));
        assertDecimal("2200", call(get("/sales-invoices/" + invoice), null, 200).path("balance"));
        assertEquals(2, call(get("/sales-invoices/" + invoice + "/credit-candidates"), null, 200).size());
        call(post("/sales-returns/" + kept + "/cancel"), Map.of("reason", "Kept after all"), 200);
    }

    private String back(String shipmentLineId, String quantity, LocalDate on, boolean replace) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("shipmentLineId", shipmentLineId, "quantity", new BigDecimal(quantity),
            "returnedOn", on.toString(), "reason", "Returned", "replace", replace, "requestId", "cn-" + UUID.randomUUID()));
        return call(post("/sales-returns"), body, 200).path("returnId").asText();
    }

    private static Map<String, Object> credit(String invoiceId, List<String> returnIds, LocalDate on, String reason) {
        Map<String, Object> body = new HashMap<>(Map.of("invoiceId", invoiceId, "returnIds", returnIds, "issueDate", on.toString(),
            "requestId", UUID.randomUUID().toString()));
        body.put("reason", reason);
        return body;
    }

    private static void assertDecimal(String expected, JsonNode actual) {
        assertEquals(0, new BigDecimal(expected).compareTo(actual.decimalValue()), actual.toString());
    }

    private String text(MockHttpServletRequestBuilder request) throws Exception {
        var response = mvc.perform(request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))).andReturn().getResponse();
        assertEquals(200, response.getStatus());
        return response.getContentAsString(StandardCharsets.UTF_8);
    }

    private JsonNode call(MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        JsonNode parsed = mapper.readTree(response.getContentAsString());
        assertEquals(expected, response.getStatus(), parsed.path("message").asText());
        return parsed.path("data");
    }
}
