package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * Sales invoices from shipments (docs/architecture/adr/ADR-056-sales-invoices.md), in a project of its own: whole-won amounts,
 * the customer's terms, both sides' details kept, a shipment on one issued invoice only, cancel and repeat, and the tax export.
 */
@AutoConfigureMockMvc
class SalesInvoiceIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;

    @Test
    void shipmentsToOneCustomerBecomeAnInvoiceInWholeWon() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Invoices " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        LocalDate today = calendar.today(project);
        String bread = item(project, "IV-BREAD-" + tag);
        String cake = item(project, "IV-CAKE-" + tag);
        String breadStock = stock(project, bread, 10);
        String cakeStock = stock(project, cake, 10);
        Map<String, Object> bakeryBody = new HashMap<>(Map.of("projectId", project, "partnerName", "Bakery " + tag, "customer", true,
            "businessNumber", "220-81-62517", "representative", "Kim", "address", "1 Mill Road"));
        bakeryBody.put("paymentTermsDays", 30);
        String bakery = call(DEMO_OWNER, post("/partners"), bakeryBody, 200).path("partnerId").asText();
        String cafe = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Cafe " + tag, "customer", true), 200)
            .path("partnerId").asText();
        JsonNode order = call(DEMO_OWNER, post("/sales-orders"), Map.of("projectId", project, "partnerId", bakery, "orderDate", today.toString(),
            "lines", List.of(Map.of("itemId", bread, "quantity", 3, "unitPrice", new BigDecimal("1234.5")),
                Map.of("itemId", cake, "quantity", new BigDecimal("2.5"), "unitPrice", new BigDecimal("999.99")))), 200);
        String orderId = order.path("salesOrderId").asText();
        call(DEMO_OWNER, post("/sales-orders/" + orderId + "/confirm"), Map.of("expectedVersion", 0), 200);
        String first = ship(orderId, today, order.path("lines").get(0).path("lineId").asText(), breadStock, "3");
        String second = ship(orderId, today, order.path("lines").get(1).path("lineId").asText(), cakeStock, "2.5");

        // No invoice before the company's own details are in.
        call(DEMO_OWNER, post("/sales-invoices"), invoice(project, bakery, List.of(first, second), today, "taxable"), 409);
        call(DEMO_OWNER, put("/billing-profiles/" + project), profile(tag, "220-81-62518", null), 400);
        JsonNode company = call(DEMO_OWNER, put("/billing-profiles/" + project), profile(tag, "123-45-67891", null), 200);
        assertEquals("123-45-67891", company.path("businessNumber").asText());
        call(DEMO_OWNER, put("/billing-profiles/" + project), profile(tag, "123-45-67891", null), 409);

        // What can go on an invoice for the bakery: both shipments, with their supply amounts in whole won.
        JsonNode candidates = call(DEMO_OWNER, get("/sales-invoices/candidates").param("projectId", project).param("partnerId", bakery), null, 200);
        assertEquals(2, candidates.size());
        assertEquals(0, new BigDecimal("2500").compareTo(candidates.get(0).path("supplyAmount").decimalValue()));
        assertEquals(0, new BigDecimal("3704").compareTo(candidates.get(1).path("supplyAmount").decimalValue()));

        // Refused: another customer's invoice, a tax type that is none, a date before the shipping.
        call(DEMO_OWNER, post("/sales-invoices"), invoice(project, cafe, List.of(first), today, "taxable"), 400);
        call(DEMO_OWNER, post("/sales-invoices"), invoice(project, bakery, List.of(first), today, "vat"), 400);
        call(DEMO_OWNER, post("/sales-invoices"), invoice(project, bakery, List.of(first), today.minusDays(1), "taxable"), 400);
        String viewer = member(project);
        call(viewer, post("/sales-invoices"), invoice(project, bakery, List.of(first), today, "taxable"), 403);

        // Issued: 3,704 + 2,500 = 6,204 supply, 620 tax (10%, cut to the won), due in the bakery's 30 days; a repeat is the same one.
        Map<String, Object> both = invoice(project, bakery, List.of(second, first), today, "taxable");
        JsonNode issued = call(DEMO_OWNER, post("/sales-invoices"), both, 200);
        assertEquals("INV-0001", issued.path("invoiceNumber").asText());
        assertEquals(0, new BigDecimal("6204").compareTo(issued.path("supplyAmount").decimalValue()));
        assertEquals(0, new BigDecimal("620").compareTo(issued.path("taxAmount").decimalValue()));
        assertEquals(0, new BigDecimal("6824").compareTo(issued.path("totalAmount").decimalValue()));
        assertEquals(today.plusDays(30).toString(), issued.path("dueDate").asText());
        assertEquals("220-81-62517", issued.path("partnerBusinessNumber").asText());
        assertEquals("Kim", issued.path("partnerRepresentative").asText());
        assertEquals("123-45-67891", issued.path("companyBusinessNumber").asText());
        assertEquals(2, issued.path("lines").size());
        assertEquals("IV-BREAD-" + tag, issued.path("lines").get(0).path("itemCode").asText());
        assertEquals(issued.path("invoiceId").asText(), call(DEMO_OWNER, post("/sales-invoices"), both, 200).path("invoiceId").asText());
        assertEquals(1, count("select count(*) from sales_invoice where project_id = ?", project));

        // A shipment is on one issued invoice; it is not cancelled while it is.
        call(DEMO_OWNER, post("/sales-invoices"), invoice(project, bakery, List.of(first), today, "taxable"), 409);
        assertEquals(0, call(DEMO_OWNER, get("/sales-invoices/candidates").param("projectId", project).param("partnerId", bakery), null, 200).size());
        call(DEMO_OWNER, post("/sales-shipments/" + first + "/cancel"), Map.of("reason", "Wrong truck"), 409);

        // The tax export lists it with both sides' numbers and its amounts.
        var export = mvc.perform(get("/sales-invoices/tax-export").param("projectId", project).param("from", today.toString())
            .param("to", today.toString()).header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))).andReturn().getResponse();
        assertEquals(200, export.getStatus());
        String csv = export.getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
        assertTrue(csv.contains("INV-0001," + today + ",taxable,123-45-67891,Mill Works " + tag + ",Lee,220-81-62517,Bakery " + tag
            + ",Kim,6204,620,6824,iv-bread-" + tag.toLowerCase() + " and 1 more,"), csv);

        // Cancelled with a reason: its shipments can go on a new invoice, here a zero-rated one.
        String path = "/sales-invoices/" + issued.path("invoiceId").asText();
        call(DEMO_OWNER, post(path + "/cancel"), Map.of("reason", " "), 400);
        assertEquals("cancelled", call(DEMO_OWNER, post(path + "/cancel"), Map.of("reason", "Wrong price"), 200).path("status").asText());
        call(DEMO_OWNER, post(path + "/cancel"), Map.of("reason", "again"), 200);
        JsonNode zero = call(DEMO_OWNER, post("/sales-invoices"), invoice(project, bakery, List.of(second), today, "zero_rated"), 200);
        assertEquals("INV-0002", zero.path("invoiceNumber").asText());
        assertEquals(0, BigDecimal.ZERO.compareTo(zero.path("taxAmount").decimalValue()));
        assertEquals(0, new BigDecimal("2500").compareTo(zero.path("totalAmount").decimalValue()));
        // The first shipment, on no invoice now, can be cancelled.
        call(DEMO_OWNER, post("/sales-shipments/" + first + "/cancel"), Map.of("reason", "Wrong truck"), 200);
        call(viewer, get(path), null, 200);
        call("unrelated-user", get("/sales-invoices").param("projectId", project), null, 403);
    }

    private static Map<String, Object> profile(String tag, String businessNumber, Long expectedVersion) {
        Map<String, Object> body = new HashMap<>();
        body.put("companyName", "Mill Works " + tag);
        body.put("businessNumber", businessNumber);
        body.put("representative", "Lee");
        body.put("expectedVersion", expectedVersion);
        return body;
    }

    private static Map<String, Object> invoice(String projectId, String partnerId, List<String> shipments, LocalDate on, String taxType) {
        return Map.of("projectId", projectId, "partnerId", partnerId, "shipmentIds", shipments, "issueDate", on.toString(),
            "taxType", taxType, "requestId", UUID.randomUUID().toString());
    }

    private String ship(String orderId, LocalDate on, String orderLineId, String inventoryId, String quantity) throws Exception {
        return call(DEMO_OWNER, post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", on.toString(),
            "requestId", UUID.randomUUID().toString(), "lines", List.of(Map.of("orderLineId", orderLineId, "inventoryId", inventoryId,
                "quantity", new BigDecimal(quantity)))), 200).path("shipmentId").asText();
    }

    private String item(String projectId, String code) throws Exception {
        return call(DEMO_OWNER, post("/items"), Map.of("projectId", projectId, "itemCode", code, "itemName", code.toLowerCase(),
            "itemType", "finished_good", "unitId", "unit_kg"), 200).path("itemId").asText();
    }

    private String stock(String projectId, String itemId, int quantity) throws Exception {
        return call(DEMO_OWNER, post("/inventories"), Map.of("projectId", projectId, "itemId", itemId, "quantity", quantity,
            "location", "FG"), 200).path("inventoryId").asText();
    }

    private int count(String sql, String argument) {
        Integer found = jdbc.queryForObject(sql, Integer.class, argument);
        return found == null ? 0 : found;
    }

    private String member(String projectId) {
        String id = UUID.randomUUID().toString();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", id, id + "@test.local", DEMO_OWNER);
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role) values(?,?,?,?)",
            UUID.randomUUID().toString(), projectId, id, "viewer");
        return id;
    }

    private JsonNode call(String user, MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(user));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        JsonNode parsed = mapper.readTree(response.getContentAsString());
        assertEquals(expected, response.getStatus(), parsed.path("message").asText());
        return parsed.path("data");
    }
}
