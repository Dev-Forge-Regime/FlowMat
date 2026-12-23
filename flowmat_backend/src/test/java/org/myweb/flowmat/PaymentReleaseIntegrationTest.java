package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * 입금을 전표에서 푸는 것(docs/architecture/adr/ADR-092-payment-release.md): 다 받은 전표의 반품도 공제하고 환불할 수 있고,
 * 푼 줄은 남으며, 다시 보내도 한 번만 풀리고, 분개는 생기지 않는다.
 */
@AutoConfigureMockMvc
class PaymentReleaseIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;

    private String project;
    private String bakery;
    private String invoice;
    private String shipmentLine;
    private LocalDate today;

    /** 10 breads at 10,000 shipped and invoiced: 110,000 with tax. */
    @BeforeEach
    void anInvoice() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        project = call(post("/projects"), Map.of("projectName", "Release " + tag, "ownerId", DEMO_OWNER), 200).path("projectId").asText();
        today = calendar.today(project);
        call(put("/billing-profiles/" + project), Map.of("companyName", "Mill Works " + tag, "businessNumber", "123-45-67891"), 200);
        bakery = call(post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag, "customer", true,
            "businessNumber", "220-81-62517"), 200).path("partnerId").asText();
        String bread = call(post("/items"), Map.of("projectId", project, "itemCode", "PR-" + tag, "itemName", "bread",
            "itemType", "finished_good", "unitId", "unit_ea", "lotManageYn", "N"), 200).path("itemId").asText();
        String shelf = call(post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 20, "location", "FG"), 200)
            .path("inventoryId").asText();
        JsonNode order = call(post("/sales-orders"), Map.of("projectId", project, "partnerId", bakery, "orderDate", today.toString(),
            "lines", List.of(Map.of("itemId", bread, "quantity", 10, "unitPrice", 10000))), 200);
        String orderId = order.path("salesOrderId").asText();
        call(post("/sales-orders/" + orderId + "/confirm"), Map.of("expectedVersion", 0), 200);
        JsonNode shipment = call(post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", today.toString(),
            "requestId", "pr-" + UUID.randomUUID(), "lines", List.of(Map.of("orderLineId",
                order.path("lines").get(0).path("lineId").asText(), "inventoryId", shelf, "quantity", 10))), 200);
        shipmentLine = shipment.path("lines").get(0).path("lineId").asText();
        invoice = call(post("/sales-invoices"), Map.of("projectId", project, "partnerId", bakery,
            "shipmentIds", List.of(shipment.path("shipmentId").asText()), "issueDate", today.toString(), "taxType", "taxable",
            "requestId", UUID.randomUUID().toString()), 200).path("invoiceId").asText();
    }

    @Test
    void paidInFullThenReturnedIsReleasedCreditedAndRefunded() throws Exception {
        String payment = pay("110000");
        String returned = back("2");
        String journalBefore = journal();

        // Without releasing, the credit is refused as before.
        call(post("/sales-credit-notes"), credit(returned, null), 409);
        JsonNode preview = call(post("/sales-credit-notes/preview"), Map.of("invoiceId", invoice, "returnIds", List.of(returned)), 200);
        assertDecimal("22000", preview.path("totalAmount"));
        assertDecimal("0", preview.path("owed"));
        assertDecimal("22000", preview.path("shortfall"));
        assertTrue(preview.path("releasable").asBoolean());
        assertEquals(payment, preview.path("releases").get(0).path("paymentId").asText());
        assertDecimal("22000", preview.path("releases").get(0).path("amount"));

        // A release that is not what the credit needs does nothing.
        call(post("/sales-credit-notes"), credit(returned, List.of(Map.of("paymentId", payment, "amount", 30000))), 409);
        assertDecimal("110000", payment(payment).path("allocated"));

        Map<String, Object> request = credit(returned, List.of(Map.of("paymentId", payment, "amount", 22000)));
        String note = call(post("/sales-credit-notes"), request, 200).path("creditNoteId").asText();
        assertEquals(note, call(post("/sales-credit-notes"), request, 200).path("creditNoteId").asText());
        JsonNode released = payment(payment);
        assertDecimal("88000", released.path("allocated"));
        assertDecimal("22000", released.path("unapplied"));
        // The row it was put on with stays, marked released; what is still on the invoice is a new row.
        assertEquals(2, released.path("allocations").size());
        assertEquals(1, count("select count(*) from payment_release where project_id = ?"));
        assertDecimal("0", call(get("/sales-invoices/" + invoice), null, 200).path("balance"));

        String refund = call(post("/customer-refunds"), Map.of("paymentId", payment, "refundedOn", today.toString(),
            "method", "bank_transfer", "reason", "Returned bread", "requestId", UUID.randomUUID().toString()), 200)
            .path("refundId").asText();
        assertDecimal("0", payment(payment).path("unapplied"));
        JsonNode owed = call(get("/receivables").param("projectId", project), null, 200);
        assertTrue(owed.isEmpty() || owed.get(0).path("balance").decimalValue().signum() == 0, owed.toString());

        // The journal: nothing for the release itself; with the credit and the refund, receivables come to zero.
        String journal = journal();
        assertEquals(receivableLines(journalBefore) + 2, receivableLines(journal), journal);
        assertEquals(0, receivableBalance(journal).signum(), journal);
        assertFalse(refund.isEmpty());
    }

    @Test
    void aPartOfAnAllocationIsReleasedOnceAndTheRestStays() throws Exception {
        String payment = pay("100000");
        Map<String, Object> request = Map.of("invoiceId", invoice, "amount", 30000, "requestId", UUID.randomUUID().toString());
        JsonNode after = call(post("/customer-payments/" + payment + "/releases"), request, 200);
        assertDecimal("70000", after.path("allocated"));
        assertDecimal("30000", after.path("unapplied"));
        assertDecimal("70000", call(post("/customer-payments/" + payment + "/releases"), request, 200).path("allocated"));
        assertDecimal("40000", call(get("/sales-invoices/" + invoice), null, 200).path("balance"));

        // The same id for something else; more than is there; not whole won; no such invoice.
        call(post("/customer-payments/" + payment + "/releases"),
            Map.of("invoiceId", "nope", "requestId", request.get("requestId")), 409);
        call(post("/customer-payments/" + payment + "/releases"), release("70001"), 409);
        call(post("/customer-payments/" + payment + "/releases"), release("0.5"), 400);
        call(post("/customer-payments/" + payment + "/releases"), Map.of("invoiceId", "nope", "requestId", "x-1"), 404);

        // The released money goes back on the invoice, and then all of it comes off with no amount named.
        call(post("/customer-payments/" + payment + "/allocations"),
            Map.of("requestId", UUID.randomUUID().toString(), "allocations", List.of(Map.of("invoiceId", invoice, "amount", 30000))), 200);
        JsonNode none = call(post("/customer-payments/" + payment + "/releases"),
            Map.of("invoiceId", invoice, "requestId", UUID.randomUUID().toString()), 200);
        assertDecimal("0", none.path("allocated"));
        assertDecimal("100000", none.path("unapplied"));
        call(post("/customer-payments/" + payment + "/releases"), release("1"), 409);

        // A cancelled payment has nothing to release.
        call(post("/customer-payments/" + payment + "/cancel"), Map.of("reason", "Wrong customer"), 200);
        call(post("/customer-payments/" + payment + "/releases"), release("1"), 409);
    }

    @Test
    void theLatestPaymentsAreReleasedFirstAndAWriteOffKeepsTheBalanceRight() throws Exception {
        String first = pay("80000");
        String second = pay("20000");
        call(post("/sales-write-offs"), Map.of("invoiceId", invoice, "amount", 10000, "writtenOffOn", today.toString(),
            "reason", "Will not pay", "requestId", UUID.randomUUID().toString()), 200);
        String returned = back("3");   // 33,000 against nothing owed.
        JsonNode preview = call(post("/sales-credit-notes/preview"), Map.of("invoiceId", invoice, "returnIds", List.of(returned)), 200);
        assertDecimal("33000", preview.path("shortfall"));
        assertEquals(second, preview.path("releases").get(0).path("paymentId").asText());
        assertDecimal("20000", preview.path("releases").get(0).path("amount"));
        assertEquals(first, preview.path("releases").get(1).path("paymentId").asText());
        assertDecimal("13000", preview.path("releases").get(1).path("amount"));
        List<Map<String, Object>> releases = new ArrayList<>();
        preview.path("releases").forEach(one -> releases.add(Map.of("paymentId", one.path("paymentId").asText(),
            "amount", one.path("amount").decimalValue())));
        call(post("/sales-credit-notes"), credit(returned, releases), 200);
        // 110,000 - 67,000 paid - 10,000 written off - 33,000 credited.
        assertDecimal("0", call(get("/sales-invoices/" + invoice), null, 200).path("balance"));
        assertDecimal("20000", payment(second).path("unapplied"));
        assertDecimal("13000", payment(first).path("unapplied"));

        // Written off more than is paid: releasing cannot cover a credit larger than paid and owed together.
        String rest = back("7");
        JsonNode short_ = call(post("/sales-credit-notes/preview"), Map.of("invoiceId", invoice, "returnIds", List.of(rest)), 200);
        assertFalse(short_.path("releasable").asBoolean());
    }

    private String pay(String amount) throws Exception {
        return call(post("/customer-payments"), Map.of("projectId", project, "partnerId", bakery, "receivedOn", today.toString(),
            "amount", new BigDecimal(amount), "method", "bank_transfer", "requestId", UUID.randomUUID().toString()), 200)
            .path("paymentId").asText();
    }

    private JsonNode payment(String id) throws Exception {
        return call(get("/customer-payments/" + id), null, 200);
    }

    private Map<String, Object> release(String amount) {
        return Map.of("invoiceId", invoice, "amount", new BigDecimal(amount), "requestId", UUID.randomUUID().toString());
    }

    private String back(String quantity) throws Exception {
        return call(post("/sales-returns"), Map.of("shipmentLineId", shipmentLine, "quantity", new BigDecimal(quantity),
            "returnedOn", today.toString(), "reason", "Returned", "replace", false, "requestId", "pr-" + UUID.randomUUID()), 200)
            .path("returnId").asText();
    }

    private Map<String, Object> credit(String returnId, List<Map<String, Object>> releases) {
        Map<String, Object> body = new HashMap<>(Map.of("invoiceId", invoice, "returnIds", List.of(returnId),
            "issueDate", today.toString(), "reason", "Returned", "requestId", UUID.randomUUID().toString()));
        if (releases != null) body.put("releases", releases);
        return body;
    }

    private String journal() throws Exception {
        var response = mvc.perform(get("/accounting-export").param("projectId", project).param("from", today.toString())
            .param("to", today.toString()).header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))).andReturn()
            .getResponse();
        assertEquals(200, response.getStatus());
        return response.getContentAsString(StandardCharsets.UTF_8);
    }

    private static long receivableLines(String journal) {
        return journal.lines().filter(line -> line.contains(",108,")).count();
    }

    /** Debits less credits of the receivable account (108). */
    private static BigDecimal receivableBalance(String journal) {
        return journal.lines().filter(line -> line.contains(",108,")).map(line -> {
            String[] cells = line.split(",");
            int at = List.of(cells).indexOf("108");
            return new BigDecimal(cells[at + 2]).subtract(new BigDecimal(cells[at + 3]));
        }).reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    private long count(String sql) {
        return jdbc.queryForObject(sql, Long.class, project);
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
