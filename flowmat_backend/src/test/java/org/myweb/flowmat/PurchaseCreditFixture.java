package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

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
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** A supplier that sells flour, for the purchase side's documents that take back (ADR-107). */
@AutoConfigureMockMvc
abstract class PurchaseCreditFixture extends IntegrationTestSupport {
    @Autowired protected MockMvc mvc;
    @Autowired protected ObjectMapper mapper;
    @Autowired protected JwtProvider jwt;
    @Autowired protected JdbcTemplate jdbc;
    @Autowired protected ProjectCalendarQuery calendar;

    protected String project;
    protected String mill;
    protected String millName;
    protected String flour;
    protected LocalDate today;

    @BeforeEach
    void supplier() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        project = ok(post("/projects"), Map.of("projectName", "Take back " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        today = calendar.today(project);
        millName = "Mill " + tag;
        mill = ok(post("/partners"), Map.of("projectId", project, "partnerName", millName, "customer", false, "supplier", true))
            .path("partnerId").asText();
        flour = ok(post("/items"), Map.of("projectId", project, "itemCode", "PCN-" + tag, "itemName", "flour",
            "itemType", "raw_material", "unitId", "unit_ea", "lotManageYn", "N")).path("itemId").asText();
    }

    /** An order of flour, received in full; answers the order with its first stock row's id as "stock". */
    protected Received receive(int quantity, int price) throws Exception {
        JsonNode order = ok(post("/purchase-orders"), Map.of("projectId", project, "supplierName", millName,
            "lines", List.of(Map.of("itemId", flour, "quantity", quantity, "unitPrice", price))));
        String path = "/purchase-orders/" + order.path("purchaseOrderId").asText();
        ok(post(path + "/order"), null);
        String line = order.path("lines").get(0).path("lineId").asText();
        String stock = ok(post(path + "/receipts"), Map.of("requestId", UUID.randomUUID().toString(),
            "lines", List.of(Map.of("lineId", line, "quantity", quantity, "location", "R1"))))
            .path("receipts").get(0).path("inventoryId").asText();
        return new Received(path, line, stock);
    }

    protected record Received(String path, String lineId, String stockId) {
    }

    /** A purchase invoice, dated as given, of every receipt on no invoice yet. */
    protected JsonNode bill(LocalDate on, String number) throws Exception {
        List<String> receipts = new ArrayList<>();
        ok(get("/purchase-invoices/candidates").param("projectId", project).param("partnerId", mill), null)
            .forEach(one -> receipts.add(one.path("receiptId").asText()));
        Map<String, Object> body = new HashMap<>(Map.of("projectId", project, "partnerId", mill, "receiptIds", receipts,
            "issueDate", on.toString(), "taxType", "taxable", "requestId", UUID.randomUUID().toString()));
        if (number != null) body.put("supplierInvoiceNumber", number);
        return ok(post("/purchase-invoices"), body);
    }

    /** A credit note taking this much off the invoice's first line. */
    protected Map<String, Object> note(JsonNode invoice, String supply) {
        return new HashMap<>(Map.of("invoiceId", invoice.path("invoiceId").asText(), "issueDate", today.toString(),
            "reason", "Price cut", "requestId", UUID.randomUUID().toString(), "lines",
            List.of(Map.of("invoiceLineId", invoice.path("lines").get(0).path("lineId").asText(), "supplyAmount", new BigDecimal(supply)))));
    }

    protected Map<String, Object> payment(String amount, String method) {
        return new HashMap<>(Map.of("projectId", project, "partnerId", mill, "paidOn", today.toString(),
            "amount", new BigDecimal(amount), "method", method, "requestId", UUID.randomUUID().toString()));
    }

    protected static Map<String, Object> because(String reason) {
        return Map.of("reason", reason);
    }

    protected JsonNode invoice(JsonNode of) throws Exception {
        return ok(get("/purchase-invoices/" + of.path("invoiceId").asText()), null);
    }

    protected String journal(LocalDate from) throws Exception {
        var response = mvc.perform(get("/accounting-export").param("projectId", project).param("from", from.toString())
            .param("to", today.toString()).header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))).andReturn()
            .getResponse();
        assertEquals(200, response.getStatus());
        return response.getContentAsString(StandardCharsets.UTF_8);
    }

    protected static void assertDecimal(String expected, JsonNode actual) {
        assertEquals(0, new BigDecimal(expected).compareTo(actual.decimalValue()), actual.toString());
    }

    protected JsonNode ok(MockHttpServletRequestBuilder request, Object body) throws Exception {
        return call(request, body, 200);
    }

    protected JsonNode call(MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        JsonNode parsed = mapper.readTree(response.getContentAsString());
        assertEquals(expected, response.getStatus(), parsed.path("message").asText());
        return expected == 200 ? parsed.path("data") : parsed.path("message");
    }

    protected String viewer() {
        String id = ProjectSweepIds.user(jdbc, UUID.randomUUID().toString());
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role) values(?,?,?,?)",
            UUID.randomUUID().toString(), project, id, "viewer");
        return id;
    }

    protected int statusAs(String user, MockHttpServletRequestBuilder request, Object body) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(user))
            .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        return mvc.perform(request).andReturn().getResponse().getStatus();
    }
}
