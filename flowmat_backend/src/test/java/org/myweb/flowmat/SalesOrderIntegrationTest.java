package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.sales.application.publicapi.SalesOrderQuery;
import org.myweb.flowmat.domain.sales.application.publicapi.SalesOrderView;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** Quotes that become sales orders (docs/architecture/adr/ADR-053-sales-orders.md), in a project of its own. */
@AutoConfigureMockMvc
class SalesOrderIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private SalesOrderQuery salesOrderQuery;

    @Test
    void aQuoteIsChangedThenConfirmedUnderItsNumberAndAnOrderCanBeCancelled() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = project("Sales " + tag);
        String bread = item(project, "SO-BREAD-" + tag);
        String cake = item(project, "SO-CAKE-" + tag);
        String elsewhere = item(project("Other sales " + tag), "SO-OTHER-" + tag);
        String bakery = partner(project, "Bakery " + tag, true, false);
        String mill = partner(project, "Mill " + tag, false, true);

        // Refused before anything is saved: no lines, a supplier only, another project's item, nothing of it, a price below 0,
        // more than four decimals, a due date before the order.
        call(DEMO_OWNER, post("/sales-orders"), quote(project, bakery, List.of(), null), 400);
        call(DEMO_OWNER, post("/sales-orders"), quote(project, mill, List.of(line(bread, "1", "10")), null), 400);
        call(DEMO_OWNER, post("/sales-orders"), quote(project, bakery, List.of(line(elsewhere, "1", "10")), null), 400);
        call(DEMO_OWNER, post("/sales-orders"), quote(project, bakery, List.of(line(bread, "0", "10")), null), 400);
        call(DEMO_OWNER, post("/sales-orders"), quote(project, bakery, List.of(line(bread, "1", "-1")), null), 400);
        call(DEMO_OWNER, post("/sales-orders"), quote(project, bakery, List.of(line(bread, "1.00001", "10")), null), 400);
        Map<String, Object> early = quote(project, bakery, List.of(line(bread, "1", "10")), null);
        early.put("dueDate", "2041-08-31");
        call(DEMO_OWNER, post("/sales-orders"), early, 400);
        assertEquals(0, count("select count(*) from sales_order where project_id = ?", project));

        // A quote, numbered, with the customer's and items' names as they are now and its value summed from its lines.
        JsonNode first = call(DEMO_OWNER, post("/sales-orders"),
            quote(project, bakery, List.of(line(bread, "10", "1500.5"), line(cake, "2.5", "0")), "PO-778"), 200);
        assertEquals("SO-0001", first.path("orderNumber").asText());
        assertEquals("quote", first.path("status").asText());
        assertEquals("Bakery " + tag, first.path("partnerName").asText());
        assertEquals("SO-BREAD-" + tag, first.path("lines").get(0).path("itemCode").asText());
        assertEquals(0, new BigDecimal("15005").compareTo(first.path("orderValue").decimalValue()));
        assertEquals(2, first.path("lines").size());
        JsonNode second = call(DEMO_OWNER, post("/sales-orders"), quote(project, bakery, List.of(line(cake, "1", "3000")), null), 200);
        assertEquals("SO-0002", second.path("orderNumber").asText());

        // Changed whole from the version it was opened at.
        String firstPath = "/sales-orders/" + first.path("salesOrderId").asText();
        Map<String, Object> change = quote(project, bakery, List.of(line(bread, "12", "1400")), "PO-778");
        change.put("expectedVersion", 1);
        call(DEMO_OWNER, put(firstPath), change, 409);
        change.put("expectedVersion", 0);
        JsonNode changed = call(DEMO_OWNER, put(firstPath), change, 200);
        assertEquals(1, changed.path("version").asLong());
        assertEquals(1, changed.path("lines").size());
        assertEquals(0, new BigDecimal("16800").compareTo(changed.path("orderValue").decimalValue()));
        assertEquals(1, count("select count(*) from sales_order_line where sales_order_id = ?", first.path("salesOrderId").asText()));

        // Confirmed from its version; a repeat answers it as it is; a confirmed order's lines no longer change.
        call(DEMO_OWNER, post(firstPath + "/confirm"), Map.of("expectedVersion", 0), 409);
        JsonNode confirmed = call(DEMO_OWNER, post(firstPath + "/confirm"), Map.of("expectedVersion", 1), 200);
        assertEquals("confirmed", confirmed.path("status").asText());
        assertEquals("SO-0001", confirmed.path("orderNumber").asText());
        assertEquals(DEMO_OWNER, confirmed.path("confirmedBy").asText());
        JsonNode again = call(DEMO_OWNER, post(firstPath + "/confirm"), Map.of("expectedVersion", 1), 200);
        assertEquals(2, again.path("version").asLong());
        change.put("expectedVersion", 2);
        call(DEMO_OWNER, put(firstPath), change, 409);

        // Cancelled with a reason; a repeat answers it as it is; a cancelled order is not confirmed.
        String secondPath = "/sales-orders/" + second.path("salesOrderId").asText();
        call(DEMO_OWNER, post(secondPath + "/cancel"), Map.of("expectedVersion", 0, "reason", " "), 400);
        JsonNode cancelled = call(DEMO_OWNER, post(secondPath + "/cancel"), Map.of("expectedVersion", 0, "reason", "Customer chose another"), 200);
        assertEquals("cancelled", cancelled.path("status").asText());
        assertEquals("Customer chose another", cancelled.path("cancelReason").asText());
        call(DEMO_OWNER, post(secondPath + "/cancel"), Map.of("expectedVersion", 0, "reason", "again"), 200);
        call(DEMO_OWNER, post(secondPath + "/confirm"), Map.of("expectedVersion", 1), 409);

        // A quote is not confirmed once its item is no longer active, nor made for a switched-off customer.
        JsonNode third = call(DEMO_OWNER, post("/sales-orders"), quote(project, bakery, List.of(line(cake, "1", "3000")), null), 200);
        jdbc.update("update item set item_status = 'inactive' where item_id = ?", cake);
        call(DEMO_OWNER, post("/sales-orders/" + third.path("salesOrderId").asText() + "/confirm"), Map.of("expectedVersion", 0), 409);
        jdbc.update("update partner set active_yn = 'N' where partner_id = ?", bakery);
        call(DEMO_OWNER, post("/sales-orders"), quote(project, bakery, List.of(line(bread, "1", "10")), null), 409);

        // Listed newest first, by status when asked.
        JsonNode listed = call(DEMO_OWNER, get("/sales-orders").param("projectId", project), null, 200);
        assertEquals(List.of("SO-0003", "SO-0002", "SO-0001"), numbers(listed));
        assertEquals(List.of("SO-0001"), numbers(call(DEMO_OWNER, get("/sales-orders").param("projectId", project).param("status", "confirmed"), null, 200)));
        call(DEMO_OWNER, get("/sales-orders").param("projectId", project).param("status", "shipped"), null, 400);

        // Shipping and planning read an order only in its own project.
        SalesOrderView view = salesOrderQuery.find(project, first.path("salesOrderId").asText()).orElseThrow();
        assertEquals("confirmed", view.status());
        assertEquals(1, view.lines().size());
        assertEquals(0, new BigDecimal("12").compareTo(view.lines().get(0).quantity()));
        assertTrue(salesOrderQuery.find("another-project", first.path("salesOrderId").asText()).isEmpty());

        // Members read; only writers change; outsiders do neither.
        String viewer = member(project, "viewer");
        call(viewer, get(firstPath), null, 200);
        call(viewer, post(firstPath + "/cancel"), Map.of("expectedVersion", 2, "reason", "no"), 403);
        call("unrelated-user", get("/sales-orders").param("projectId", project), null, 403);
    }

    private static Map<String, Object> quote(String projectId, String partnerId, List<Map<String, Object>> lines, String reference) {
        Map<String, Object> body = new HashMap<>();
        body.put("projectId", projectId);
        body.put("partnerId", partnerId);
        body.put("orderDate", "2041-09-01");
        body.put("dueDate", "2041-09-15");
        body.put("customerReference", reference);
        body.put("lines", lines);
        return body;
    }

    private static Map<String, Object> line(String itemId, String quantity, String unitPrice) {
        return Map.of("itemId", itemId, "quantity", new BigDecimal(quantity), "unitPrice", new BigDecimal(unitPrice));
    }

    private static List<String> numbers(JsonNode list) {
        List<String> found = new ArrayList<>();
        list.forEach(one -> found.add(one.path("orderNumber").asText()));
        return found;
    }

    private String project(String name) throws Exception {
        return call(DEMO_OWNER, post("/projects"), Map.of("projectName", name, "ownerId", DEMO_OWNER), 200).path("projectId").asText();
    }

    private String item(String projectId, String code) throws Exception {
        return call(DEMO_OWNER, post("/items"), Map.of("projectId", projectId, "itemCode", code, "itemName", code.toLowerCase(),
            "itemType", "finished_good", "unitId", "unit_kg"), 200).path("itemId").asText();
    }

    private String partner(String projectId, String name, boolean customer, boolean supplier) throws Exception {
        return call(DEMO_OWNER, post("/partners"), Map.of("projectId", projectId, "partnerName", name, "customer", customer,
            "supplier", supplier), 200).path("partnerId").asText();
    }

    private int count(String sql, String argument) {
        Integer found = jdbc.queryForObject(sql, Integer.class, argument);
        return found == null ? 0 : found;
    }

    /** A new member of a project. */
    private String member(String projectId, String role) {
        String id = UUID.randomUUID().toString();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", id, id + "@test.local", DEMO_OWNER);
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role) values(?,?,?,?)",
            UUID.randomUUID().toString(), projectId, id, role);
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
