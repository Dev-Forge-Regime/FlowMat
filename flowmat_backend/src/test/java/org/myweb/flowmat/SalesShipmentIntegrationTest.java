package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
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
 * Shipments of confirmed sales orders (docs/architecture/adr/ADR-054-sales-shipments.md), in a project of its own: stock leaves
 * through inventory's issue, earliest expiry first; a repeated request takes stock once; a cancelled shipment's stock comes back;
 * each stock record's quantity stays the sum of its ledger.
 */
@AutoConfigureMockMvc
class SalesShipmentIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;

    @Test
    void anOrderShipsFromStockEarliestExpiryFirstAndACancelledShipmentGivesItBack() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Shipments " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        LocalDate today = calendar.today(project);
        String bread = item(project, "SH-BREAD-" + tag, true);
        String cake = item(project, "SH-CAKE-" + tag, false);
        String late = lotStock(project, bread, "LATE-" + tag, today.plusDays(30), 5, "A1");
        String soon = lotStock(project, bread, "SOON-" + tag, today.plusDays(10), 5, "B1");
        String expired = lotStock(project, bread, "OLD-" + tag, today.minusDays(1), 5, "C1");
        String shelf = stock(project, cake, 10, "W1");
        String held = stock(project, cake, 3, "Q1");
        call(DEMO_OWNER, post("/inventory-transactions"), Map.of("inventoryId", held, "transactionType", "quarantine",
            "requestId", UUID.randomUUID().toString()), 200);
        String customer = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag,
            "customer", true), 200).path("partnerId").asText();
        Map<String, Object> quote = new HashMap<>(Map.of("projectId", project, "partnerId", customer, "orderDate", today.toString(),
            "lines", List.of(Map.of("itemId", bread, "quantity", 8, "unitPrice", 1000), Map.of("itemId", cake, "quantity", 4, "unitPrice", 500))));
        JsonNode order = call(DEMO_OWNER, post("/sales-orders"), quote, 200);
        String orderId = order.path("salesOrderId").asText();
        String breadLine = order.path("lines").get(0).path("lineId").asText();
        String cakeLine = order.path("lines").get(1).path("lineId").asText();

        // A quote does not ship.
        call(DEMO_OWNER, post("/sales-shipments"), shipment(orderId, today, List.of(line(breadLine, soon, "1"))), 409);
        call(DEMO_OWNER, post("/sales-orders/" + orderId + "/confirm"), Map.of("expectedVersion", 0), 200);

        // The stock it can leave from: earliest expiry first, without the expired LOT or the quarantined record; picks fill what is left.
        JsonNode options = call(DEMO_OWNER, get("/sales-orders/" + orderId + "/shipping-options"), null, 200);
        JsonNode breadOptions = options.path("lines").get(0);
        assertEquals(List.of(soon, late), ids(breadOptions.path("stock"), "inventoryId"));
        assertEquals(List.of(soon, late), ids(breadOptions.path("suggested"), "inventoryId"));
        assertEquals(0, new BigDecimal("3").compareTo(breadOptions.path("suggested").get(1).path("quantity").decimalValue()));
        assertEquals(List.of(shelf), ids(options.path("lines").get(1).path("stock"), "inventoryId"));

        // Refused before any stock moves: more than ordered, another item's record, quarantined, expired, more than is there.
        call(DEMO_OWNER, post("/sales-shipments"), shipment(orderId, today, List.of(line(breadLine, soon, "5"), line(breadLine, late, "4"))), 409);
        call(DEMO_OWNER, post("/sales-shipments"), shipment(orderId, today, List.of(line(breadLine, shelf, "1"))), 400);
        call(DEMO_OWNER, post("/sales-shipments"), shipment(orderId, today, List.of(line(cakeLine, held, "1"))), 409);
        call(DEMO_OWNER, post("/sales-shipments"), shipment(orderId, today, List.of(line(breadLine, expired, "1"))), 409);
        call(DEMO_OWNER, post("/sales-shipments"), shipment(orderId, today, List.of(line(breadLine, soon, "6"))), 409);
        call(DEMO_OWNER, post("/sales-shipments"), shipment(orderId, today.minusDays(1), List.of(line(breadLine, soon, "1"))), 400);
        String viewer = member(project);
        call(viewer, post("/sales-shipments"), shipment(orderId, today, List.of(line(breadLine, soon, "1"))), 403);
        assertEquals(0, ledgerRows(project));

        // Shipped: stock goes down once, even when the request is sent again.
        Map<String, Object> first = shipment(orderId, today, List.of(line(breadLine, soon, "5"), line(cakeLine, shelf, "4")));
        JsonNode shipped = call(DEMO_OWNER, post("/sales-shipments"), first, 200);
        assertEquals("SH-0001", shipped.path("shipmentNumber").asText());
        assertEquals(0, new BigDecimal("7000").compareTo(shipped.path("shipmentValue").decimalValue()));
        assertEquals("SOON-" + tag, shipped.path("lines").get(0).path("lotNo").asText());
        JsonNode again = call(DEMO_OWNER, post("/sales-shipments"), first, 200);
        assertEquals(shipped.path("shipmentId").asText(), again.path("shipmentId").asText());
        assertQuantity(soon, "0");
        assertQuantity(shelf, "6");
        assertEquals(2, ledgerRows(project));
        assertEquals("partial", call(DEMO_OWNER, get("/sales-orders/" + orderId), null, 200).path("shipping").asText());

        // An order with shipments is not cancelled; the rest ships, and the order is shipped in full.
        call(DEMO_OWNER, post("/sales-orders/" + orderId + "/cancel"), Map.of("expectedVersion", 1, "reason", "no"), 409);
        JsonNode second = call(DEMO_OWNER, post("/sales-shipments"), shipment(orderId, today, List.of(line(breadLine, late, "3"))), 200);
        assertEquals("SH-0002", second.path("shipmentNumber").asText());
        JsonNode full = call(DEMO_OWNER, get("/sales-orders/" + orderId), null, 200);
        assertEquals("full", full.path("shipping").asText());
        assertEquals(0, new BigDecimal("8").compareTo(full.path("lines").get(0).path("shippedQuantity").decimalValue()));
        call(DEMO_OWNER, post("/sales-shipments"), shipment(orderId, today, List.of(line(cakeLine, shelf, "1"))), 409);

        // Cancelled with a reason: its stock comes back, and a repeat answers it as it is.
        String firstPath = "/sales-shipments/" + shipped.path("shipmentId").asText();
        call(DEMO_OWNER, post(firstPath + "/cancel"), Map.of("reason", " "), 400);
        JsonNode cancelled = call(DEMO_OWNER, post(firstPath + "/cancel"), Map.of("reason", "Wrong truck"), 200);
        assertEquals("cancelled", cancelled.path("status").asText());
        call(DEMO_OWNER, post(firstPath + "/cancel"), Map.of("reason", "again"), 200);
        assertQuantity(soon, "5");
        assertQuantity(shelf, "10");
        assertQuantity(late, "2");
        assertEquals("partial", call(DEMO_OWNER, get("/sales-orders/" + orderId), null, 200).path("shipping").asText());
        assertEquals(List.of("SH-0002", "SH-0001"),
            ids(call(DEMO_OWNER, get("/sales-shipments").param("projectId", project).param("salesOrderId", orderId), null, 200), "shipmentNumber"));

        // Every stock record still holds the sum of its ledger.
        assertEquals(0, count("select count(*) from inventory i where i.project_id = ? and i.quantity <> "
            + "(select coalesce(sum(t.quantity_delta), 0) from inventory_transaction t where t.inventory_id = i.inventory_id)", project));
        call(viewer, get(firstPath), null, 200);
        call("unrelated-user", get("/sales-shipments").param("projectId", project), null, 403);
    }

    private static Map<String, Object> shipment(String orderId, LocalDate on, List<Map<String, Object>> lines) {
        return Map.of("salesOrderId", orderId, "shippedOn", on.toString(), "requestId", UUID.randomUUID().toString(), "lines", lines);
    }

    private static Map<String, Object> line(String orderLineId, String inventoryId, String quantity) {
        return Map.of("orderLineId", orderLineId, "inventoryId", inventoryId, "quantity", new BigDecimal(quantity));
    }

    private static List<String> ids(JsonNode list, String field) {
        List<String> found = new ArrayList<>();
        list.forEach(one -> found.add(one.path(field).asText()));
        return found;
    }

    private String item(String projectId, String code, boolean lots) throws Exception {
        return call(DEMO_OWNER, post("/items"), Map.of("projectId", projectId, "itemCode", code, "itemName", code.toLowerCase(),
            "itemType", "finished_good", "unitId", "unit_kg", "lotManageYn", lots ? "Y" : "N"), 200).path("itemId").asText();
    }

    private String lotStock(String projectId, String itemId, String lotNo, LocalDate expiry, int quantity, String location) throws Exception {
        String lot = call(DEMO_OWNER, post("/lots"), Map.of("projectId", projectId, "itemId", itemId, "lotNo", lotNo,
            "expiryDate", expiry.toString()), 200).path("lotId").asText();
        return call(DEMO_OWNER, post("/inventories"), Map.of("projectId", projectId, "itemId", itemId, "quantity", quantity,
            "location", location, "lotId", lot), 200).path("inventoryId").asText();
    }

    private String stock(String projectId, String itemId, int quantity, String location) throws Exception {
        return call(DEMO_OWNER, post("/inventories"), Map.of("projectId", projectId, "itemId", itemId, "quantity", quantity,
            "location", location), 200).path("inventoryId").asText();
    }

    private void assertQuantity(String inventoryId, String expected) throws Exception {
        assertEquals(0, new BigDecimal(expected).compareTo(call(DEMO_OWNER, get("/inventories/" + inventoryId), null, 200)
            .path("quantity").decimalValue()), inventoryId);
    }

    private int ledgerRows(String projectId) {
        return count("select count(*) from inventory_transaction where project_id = ? and reference_type = 'sales_shipment_line'", projectId);
    }

    private int count(String sql, String argument) {
        Integer found = jdbc.queryForObject(sql, Integer.class, argument);
        return found == null ? 0 : found;
    }

    /** A new viewer of a project. */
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
