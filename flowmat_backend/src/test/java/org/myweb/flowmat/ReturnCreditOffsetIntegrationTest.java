package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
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
 * Offset payments that settle with return credits (docs/architecture/adr/ADR-068-return-credit-offset.md), in a project of its own:
 * an offset names the supplier's credits it uses, at most what is left of each and adding up to its amount; a credit cannot be
 * lowered below what live offsets used; cancelling the offset gives the credit back.
 */
@AutoConfigureMockMvc
class ReturnCreditOffsetIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private ProjectCalendarQuery calendar;

    @Test
    void anOffsetUsesTheSuppliersReturnCreditAndGivesItBackWhenCancelled() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(post("/projects"), Map.of("projectName", "Offset " + tag, "ownerId", DEMO_OWNER), 200).path("projectId").asText();
        LocalDate today = calendar.today(project);
        String millName = "Mill Co " + tag;
        String mill = call(post("/partners"), Map.of("projectId", project, "partnerName", millName, "customer", false, "supplier", true), 200)
            .path("partnerId").asText();
        String oat = call(post("/partners"), Map.of("projectId", project, "partnerName", "Oat Co " + tag, "customer", false,
            "supplier", true), 200).path("partnerId").asText();
        String flour = call(post("/items"), Map.of("projectId", project, "itemCode", "RC-FLOUR-" + tag, "itemName", "flour",
            "itemType", "raw_material", "unitId", "unit_kg"), 200).path("itemId").asText();

        // Flour 10 at 1,000 from Mill came and was billed; 4 went back and Mill credited 4,000.5 for them (4,000 in whole won).
        String credit = creditedReturn(project, millName, flour, "4000.5");
        String oatCredit = creditedReturn(project, "Oat Co " + tag, flour, "500");
        JsonNode receipts = call(get("/purchase-invoices/candidates").param("projectId", project).param("partnerId", mill), null, 200);
        call(post("/purchase-invoices"), Map.of("projectId", project, "partnerId", mill, "receiptIds", List.of(receipts.get(0).path("receiptId").asText()),
            "issueDate", today.toString(), "taxType", "taxable", "requestId", UUID.randomUUID().toString()), 200);

        JsonNode options = call(get("/supplier-credits").param("projectId", project).param("partnerId", mill), null, 200);
        assertEquals(1, options.size(), options.toString());
        assertEquals(credit, options.get(0).path("returnId").asText());
        assertDecimal("4000", options.get(0).path("leftAmount"));

        // Refused: credits on a transfer, another supplier's credit, credits that do not add up, more than is left.
        call(post("/supplier-payments"), payment(project, mill, "4000", "bank_transfer", List.of(use(credit, null))), 400);
        call(post("/supplier-payments"), payment(project, mill, "500", "offset", List.of(use(oatCredit, null))), 400);
        call(post("/supplier-payments"), payment(project, mill, "3000", "offset", List.of(use(credit, null))), 400);
        call(post("/supplier-payments"), payment(project, mill, "4001", "offset", List.of(use(credit, "4001"))), 409);

        // An offset of 4,000 uses the whole credit and settles 4,000 of the invoice; a repeat records nothing more.
        Map<String, Object> offset = payment(project, mill, "4000", "offset", List.of(use(credit, null)));
        JsonNode paid = call(post("/supplier-payments"), offset, 200);
        assertDecimal("4000", paid.path("allocated"));
        assertEquals(credit, paid.path("credits").get(0).path("returnId").asText());
        assertDecimal("4000", paid.path("credits").get(0).path("amount"));
        call(post("/supplier-payments"), offset, 200);
        assertDecimal("0", call(get("/supplier-credits").param("projectId", project).param("partnerId", mill), null, 200)
            .get(0).path("leftAmount"));
        call(post("/supplier-payments"), payment(project, mill, "1", "offset", List.of(use(credit, "1"))), 409);

        // The credit cannot be lowered below what the offset used, nor withdrawn.
        String orderPath = "/purchase-orders/" + options.get(0).path("purchaseOrderId").asText() + "/returns/" + credit + "/credit";
        call(put(orderPath), Map.of("amount", new BigDecimal("3000"), "reason", "Recounted"), 409);
        Map<String, Object> withdraw = new HashMap<>();
        withdraw.put("amount", null);
        withdraw.put("reason", "Not credited");
        call(put(orderPath), withdraw, 409);

        // Cancelled: the credit is free again and can be lowered; a part of it is used next.
        call(post("/supplier-payments/" + paid.path("paymentId").asText() + "/cancel"), Map.of("reason", "Wrong supplier note"), 200);
        call(put(orderPath), Map.of("amount", new BigDecimal("3500"), "reason", "Recounted"), 200);
        assertDecimal("3500", call(get("/supplier-credits").param("projectId", project).param("partnerId", mill), null, 200)
            .get(0).path("leftAmount"));
        call(post("/supplier-payments"), payment(project, mill, "2000", "offset", List.of(use(credit, "2000"))), 200);
        JsonNode left = call(get("/supplier-credits").param("projectId", project).param("partnerId", mill), null, 200).get(0);
        assertDecimal("2000", left.path("usedAmount"));
        assertDecimal("1500", left.path("leftAmount"));
        call(put(orderPath), Map.of("amount", new BigDecimal("2000"), "reason", "Recounted again"), 200);
    }

    /** An ordered, received purchase of flour 10 at 1,000 from the supplier, 4 returned and credited; answers the return id. */
    private String creditedReturn(String project, String supplierName, String itemId, String amount) throws Exception {
        JsonNode draft = call(post("/purchase-orders"), Map.of("projectId", project, "supplierName", supplierName,
            "lines", List.of(Map.of("itemId", itemId, "quantity", 10, "unitPrice", 1000))), 200);
        String path = "/purchase-orders/" + draft.path("purchaseOrderId").asText();
        JsonNode order = call(post(path + "/order"), null, 200);
        String line = order.path("lines").get(0).path("lineId").asText();
        JsonNode received = call(post(path + "/receipts"), Map.of("requestId", UUID.randomUUID().toString(),
            "lines", List.of(Map.of("lineId", line, "quantity", 10, "location", "RM"))), 200);
        String stock = received.path("receipts").get(0).path("inventoryId").asText();
        Map<String, Object> back = new HashMap<>(Map.of("requestId", UUID.randomUUID().toString(), "lineId", line, "inventoryId", stock,
            "quantity", 4, "reason", "Wet bags", "replacement", false));
        String returnId = call(post(path + "/returns"), back, 200).path("returns").get(0).path("returnId").asText();
        call(post(path + "/returns/" + returnId + "/credit"), Map.of("amount", new BigDecimal(amount), "creditNote", "CN-" + returnId.substring(0, 4)), 200);
        return returnId;
    }

    private static Map<String, Object> use(String returnId, String amount) {
        Map<String, Object> body = new HashMap<>();
        body.put("returnId", returnId);
        body.put("amount", amount == null ? null : new BigDecimal(amount));
        return body;
    }

    private static Map<String, Object> payment(String project, String supplier, String amount, String method, List<Map<String, Object>> credits) {
        Map<String, Object> body = new HashMap<>(Map.of("projectId", project, "partnerId", supplier, "paidOn", LocalDate.now().toString(),
            "amount", new BigDecimal(amount), "method", method, "requestId", UUID.randomUUID().toString()));
        body.put("allocations", null);
        body.put("credits", credits);
        return body;
    }

    private static void assertDecimal(String expected, JsonNode actual) {
        assertEquals(0, new BigDecimal(expected).compareTo(actual.decimalValue()), actual.toString());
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
