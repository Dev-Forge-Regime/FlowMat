package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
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
 * 공급처 지급의 배분 풀기(docs/architecture/adr/ADR-092-payment-release.md): 받은 돈과 같은 규칙. 푼 줄은 남고, 다시 보내도 한
 * 번만 풀리며, 푼 돈은 다른 전표에 가고, 분개는 생기지 않는다.
 */
@AutoConfigureMockMvc
class SupplierPaymentReleaseIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;

    private String project;
    private String mill;
    private String first;
    private String second;
    private LocalDate today;

    /** Two purchase invoices of one supplier: 11,000 each with tax. */
    @BeforeEach
    void twoInvoices() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        project = call(post("/projects"), Map.of("projectName", "Release " + tag, "ownerId", DEMO_OWNER), 200).path("projectId").asText();
        today = calendar.today(project);
        mill = call(post("/partners"), Map.of("projectId", project, "partnerName", "Mill " + tag, "customer", false, "supplier", true),
            200).path("partnerId").asText();
        String flour = call(post("/items"), Map.of("projectId", project, "itemCode", "SR-" + tag, "itemName", "flour",
            "itemType", "raw_material", "unitId", "unit_ea", "lotManageYn", "N"), 200).path("itemId").asText();
        first = bill("Mill " + tag, flour, "T-1-" + tag);
        second = bill("Mill " + tag, flour, "T-2-" + tag);
    }

    @Test
    void aPaidInvoiceIsReleasedOnceAndTheMoneyGoesElsewhere() throws Exception {
        String payment = pay("11000", first);
        String journal = journal();

        Map<String, Object> request = Map.of("invoiceId", first, "amount", 4000, "requestId", UUID.randomUUID().toString());
        JsonNode after = call(post(path(payment) + "/releases"), request, 200);
        assertDecimal("7000", after.path("allocated"));
        assertDecimal("4000", after.path("unapplied"));
        // The row it was put on with stays, released; what is still on the invoice is a new one.
        assertEquals(2, after.path("allocations").size());
        assertDecimal("7000", call(post(path(payment) + "/releases"), request, 200).path("allocated"));
        assertDecimal("4000", invoice(first).path("balance"));
        assertEquals(journal, journal());
        assertEquals(1, jdbc.queryForObject("select count(*) from supplier_payment_release where project_id = ?", Long.class, project));

        // The same id for something else; more than is there; not whole won; no such invoice.
        call(post(path(payment) + "/releases"), Map.of("invoiceId", second, "requestId", request.get("requestId")), 409);
        call(post(path(payment) + "/releases"), release(first, "7001"), 409);
        call(post(path(payment) + "/releases"), release(first, "0.5"), 400);
        call(post(path(payment) + "/releases"), release("nope", "1"), 404);
        call(post(path(payment) + "/releases"), release(second, "1"), 409);

        // The freed 4,000 pays part of the other invoice.
        JsonNode moved = call(post(path(payment) + "/allocations"), Map.of("requestId", UUID.randomUUID().toString(),
            "allocations", List.of(Map.of("invoiceId", second, "amount", 4000))), 200);
        assertDecimal("0", moved.path("unapplied"));
        assertDecimal("7000", invoice(second).path("balance"));

        // With no amount named, all on that invoice comes off; then the invoice can be cancelled.
        call(post(path(payment) + "/releases"), Map.of("invoiceId", first, "requestId", UUID.randomUUID().toString()), 200);
        assertDecimal("11000", invoice(first).path("balance"));
        call(post("/purchase-invoices/" + first + "/cancel"), Map.of("reason", "Wrong price"), 200);
        JsonNode owed = call(get("/payables").param("projectId", project), null, 200).get(0);
        assertDecimal("7000", owed.path("balance"));

        // A cancelled payment has nothing to release.
        call(post(path(payment) + "/cancel"), Map.of("reason", "Sent twice"), 200);
        call(post(path(payment) + "/releases"), release(second, "1"), 409);
    }

    private static String path(String payment) {
        return "/supplier-payments/" + payment;
    }

    private String pay(String amount, String invoice) throws Exception {
        return call(post("/supplier-payments"), Map.of("projectId", project, "partnerId", mill, "paidOn", today.toString(),
            "amount", new BigDecimal(amount), "method", "bank_transfer", "requestId", UUID.randomUUID().toString(),
            "allocations", List.of(Map.of("invoiceId", invoice, "amount", new BigDecimal(amount)))), 200).path("paymentId").asText();
    }

    private Map<String, Object> release(String invoice, String amount) {
        return Map.of("invoiceId", invoice, "amount", new BigDecimal(amount), "requestId", UUID.randomUUID().toString());
    }

    /** Ten flour ordered at 1,000, received and billed: 11,000. */
    private String bill(String supplier, String item, String number) throws Exception {
        JsonNode order = call(post("/purchase-orders"), Map.of("projectId", project, "supplierName", supplier,
            "lines", List.of(Map.of("itemId", item, "quantity", 10, "unitPrice", 1000))), 200);
        String orderId = order.path("purchaseOrderId").asText();
        call(post("/purchase-orders/" + orderId + "/order"), null, 200);
        call(post("/purchase-orders/" + orderId + "/receipts"), Map.of("requestId", UUID.randomUUID().toString(),
            "lines", List.of(Map.of("lineId", order.path("lines").get(0).path("lineId").asText(), "quantity", 10, "location", "R1"))), 200);
        String receipt = call(get("/purchase-invoices/candidates").param("projectId", project).param("partnerId", mill), null, 200)
            .get(0).path("receiptId").asText();
        Map<String, Object> body = new HashMap<>(Map.of("projectId", project, "partnerId", mill, "receiptIds", List.of(receipt),
            "issueDate", today.toString(), "supplierInvoiceNumber", number, "taxType", "taxable",
            "requestId", UUID.randomUUID().toString()));
        return call(post("/purchase-invoices"), body, 200).path("invoiceId").asText();
    }

    private JsonNode invoice(String id) throws Exception {
        return call(get("/purchase-invoices/" + id), null, 200);
    }

    private String journal() throws Exception {
        var response = mvc.perform(get("/accounting-export").param("projectId", project).param("from", today.toString())
            .param("to", today.toString()).header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))).andReturn()
            .getResponse();
        assertEquals(200, response.getStatus());
        return response.getContentAsString(StandardCharsets.UTF_8);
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
