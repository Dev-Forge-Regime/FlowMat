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
 * Stock held for a sales order line (docs/architecture/adr/ADR-066-sales-order-reservations.md), in a project of its own: the LOT
 * the line's work order made is offered first and held through inventory's reserve; no other order can ship it, the line's own
 * shipment takes it first, a cancelled shipment holds it again, and releasing or cancelling the order gives it back. Every stock
 * record keeps quantity = sum of its ledger and reserved = sum of its reserved deltas.
 */
@AutoConfigureMockMvc
class SalesReservationIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;

    @Test
    void theLotMadeForALineIsHeldForItShippedFirstAndGivenBack() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Hold " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        LocalDate today = calendar.today(project);
        String bread = item(project, "HD-BREAD-" + tag, true);
        String cake = item(project, "HD-CAKE-" + tag, false);
        String old = lotStock(project, bread, "OLD-" + tag, today.plusDays(5), 5, "A1");
        String made = lotStock(project, bread, "MADE-" + tag, today.plusDays(30), 1, "B1");
        String madeLot = jdbc.queryForObject("select lot_id from inventory where inventory_id = ?", String.class, made);
        String cakes = call(DEMO_OWNER, post("/inventories"), Map.of("projectId", project, "itemId", cake, "quantity", 3,
            "location", "C1"), 200).path("inventoryId").asText();
        String customer = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag,
            "customer", true), 200).path("partnerId").asText();
        JsonNode mine = order(project, customer, bread, 8, today);
        String orderId = mine.path("salesOrderId").asText();
        String line = mine.path("lines").get(0).path("lineId").asText();
        JsonNode other = order(project, customer, bread, 5, today);
        String otherId = other.path("salesOrderId").asText();
        String otherLine = other.path("lines").get(0).path("lineId").asText();

        // A quote holds nothing.
        call(DEMO_OWNER, post("/sales-order-reservations"), hold(orderId, List.of(pick(line, old, "1"))), 409);
        confirm(orderId);
        confirm(otherId);

        // The line's work order makes 4 into the MADE LOT; that record comes first, marked, before the earlier-expiring one.
        madeBy(project, bread, line, made, madeLot, 4);
        JsonNode options = call(DEMO_OWNER, get("/sales-orders/" + orderId + "/reservation-options"), null, 200).path("lines").get(0);
        assertEquals(List.of(made, old), ids(options.path("stock"), "inventoryId"));
        assertTrue(options.path("stock").get(0).path("madeForLine").asBoolean());
        assertFalse(options.path("stock").get(1).path("madeForLine").asBoolean());
        assertEquals(List.of(made, old), ids(options.path("suggested"), "inventoryId"));
        assertDecimal("8", options.path("leftToReserve"));
        assertDecimal("3", options.path("suggested").get(1).path("quantity"));

        // Refused before any stock is held: more than ordered, more than the record has, another item's record, a viewer.
        call(DEMO_OWNER, post("/sales-order-reservations"), hold(orderId, List.of(pick(line, made, "5"), pick(line, old, "4"))), 409);
        call(DEMO_OWNER, post("/sales-order-reservations"), hold(orderId, List.of(pick(line, made, "6"))), 409);
        call(DEMO_OWNER, post("/sales-order-reservations"), hold(orderId, List.of(pick(line, cakes, "1"))), 400);
        String viewer = member(project);
        call(viewer, post("/sales-order-reservations"), hold(orderId, List.of(pick(line, made, "1"))), 403);
        assertReserved(made, "0");

        // Held: the record is reserved once, even when the request is sent again; the order shows it.
        Map<String, Object> first = hold(orderId, List.of(pick(line, made, "5")));
        JsonNode held = call(DEMO_OWNER, post("/sales-order-reservations"), first, 200).path("lines").get(0);
        call(DEMO_OWNER, post("/sales-order-reservations"), first, 200);
        assertReserved(made, "5");
        assertDecimal("5", held.path("reservedQuantity"));
        assertEquals("MADE-" + tag, held.path("reservations").get(0).path("lotNo").asText());
        String reservation = held.path("reservations").get(0).path("reservationId").asText();
        assertEquals(1, count("select count(*) from inventory_transaction where reference_type = 'sales_order_reservation' "
            + "and reference_id = ?", reservation));

        // Another order cannot take it: it is not offered, and shipping it is refused. The suggestion counts it for its line.
        JsonNode otherOptions = call(DEMO_OWNER, get("/sales-orders/" + otherId + "/shipping-options"), null, 200).path("lines").get(0);
        assertEquals(List.of(old), ids(otherOptions.path("stock"), "inventoryId"));
        call(DEMO_OWNER, post("/sales-shipments"), ship(otherId, today, otherLine, made, "1"), 409);
        JsonNode suggestion = call(DEMO_OWNER, get("/sales-order-plan-suggestions").param("projectId", project)
            .param("salesOrderId", orderId), null, 200).get(0);
        assertDecimal("5", suggestion.path("reservedQuantity"));

        // The line's own shipment takes what it holds first: 3 shipped, 2 still held.
        JsonNode shipOptions = call(DEMO_OWNER, get("/sales-orders/" + orderId + "/shipping-options"), null, 200).path("lines").get(0);
        assertEquals(made, shipOptions.path("stock").get(0).path("inventoryId").asText());
        assertDecimal("5", shipOptions.path("stock").get(0).path("heldForLine"));
        JsonNode shipment = call(DEMO_OWNER, post("/sales-shipments"), ship(orderId, today, line, made, "3"), 200);
        assertQuantity(made, "2");
        assertReserved(made, "2");
        assertDecimal("2", call(DEMO_OWNER, get("/sales-orders/" + orderId), null, 200).path("lines").get(0).path("reservedQuantity"));

        // Cancelling the shipment holds the 3 again.
        call(DEMO_OWNER, post("/sales-shipments/" + shipment.path("shipmentId").asText() + "/cancel"), Map.of("reason", "Wrong truck"), 200);
        assertQuantity(made, "5");
        assertReserved(made, "5");

        // Released: nothing is held; a repeat answers the order as it is.
        call(viewer, post("/sales-order-reservations/" + reservation + "/release"), Map.of(), 403);
        JsonNode released = call(DEMO_OWNER, post("/sales-order-reservations/" + reservation + "/release"), Map.of("reason", "Sold elsewhere"), 200);
        assertEquals(0, released.path("lines").get(0).path("reservations").size());
        call(DEMO_OWNER, post("/sales-order-reservations/" + reservation + "/release"), Map.of(), 200);
        assertReserved(made, "0");

        // Held again, then the order is cancelled: what it held is given back.
        call(DEMO_OWNER, post("/sales-order-reservations"), hold(orderId, List.of(pick(line, made, "2"))), 200);
        assertReserved(made, "2");
        // The shipment picks what the line holds first (MADE's 2), then free stock earliest expiry first: OLD's 5 before MADE's 1.
        JsonNode picks = call(DEMO_OWNER, get("/sales-orders/" + orderId + "/shipping-options"), null, 200).path("lines").get(0)
            .path("suggested");
        assertEquals(List.of(made, old), ids(picks, "inventoryId"));
        assertDecimal("3", picks.get(0).path("quantity"));
        assertDecimal("5", picks.get(1).path("quantity"));
        long version = call(DEMO_OWNER, get("/sales-orders/" + orderId), null, 200).path("version").asLong();
        call(DEMO_OWNER, post("/sales-orders/" + orderId + "/cancel"), Map.of("expectedVersion", version, "reason", "Customer left"), 200);
        assertReserved(made, "0");
        assertReserved(old, "0");

        // Every record holds the sums of its ledger.
        assertEquals(0, count("select count(*) from inventory i where i.project_id = ? and (i.quantity <> "
            + "(select coalesce(sum(t.quantity_delta), 0) from inventory_transaction t where t.inventory_id = i.inventory_id) "
            + "or coalesce(i.reserved_quantity, 0) <> "
            + "(select coalesce(sum(t.reserved_delta), 0) from inventory_transaction t where t.inventory_id = i.inventory_id))", project));
    }

    /** A draft work order for the line from a one-step flow, approved, whose actual run records the output into the record. */
    private void madeBy(String project, String item, String lineId, String inventoryId, String lotId, int quantity) throws Exception {
        String workflow = call(DEMO_OWNER, post("/workflows"), Map.of("projectId", project, "workflowName", "Bake " + lineId), 200)
            .path("workflowId").asText();
        String node = call(DEMO_OWNER, post("/processes"), Map.of("workflowId", workflow, "processName", "Bake", "nodeType", "process"), 200)
            .path("processId").asText();
        String port = call(DEMO_OWNER, post("/process-ios"), Map.of("processId", node, "direction", "output", "itemId", item,
            "quantity", 1, "unit", "ea", "resourceType", "product"), 200).path("processIoId").asText();
        call(DEMO_OWNER, put("/processes/" + node + "/requirements"), Map.of("requirements", List.of(Map.of("kind", "time", "amount", 5))), 200);
        call(DEMO_OWNER, post("/workflows/" + workflow + "/revisions"), null, 200);
        Map<String, Object> target = Map.of("processIoId", port, "quantity", quantity);
        JsonNode plan = call(DEMO_OWNER, post("/workflows/" + workflow + "/plan-previews"), Map.of("target", target), 200);
        Map<String, Object> body = new HashMap<>();
        body.put("target", target);
        body.put("basis", mapper.convertValue(plan.path("basis"), Map.class));
        body.put("requestId", "hd-" + UUID.randomUUID());
        body.put("demand", Map.of("type", "sales_order_line", "id", lineId));
        body.put("supplierName", "Any supplier");
        String workOrder = call(DEMO_OWNER, post("/workflows/" + workflow + "/plan-confirmations"), body, 200).path("workOrderId").asText();
        call(DEMO_OWNER, post("/work-orders/" + workOrder + "/approve"), null, 200);
        String run = call(DEMO_OWNER, post("/production-runs/start"), Map.of("projectId", project, "workflowId", workflow,
            "workOrderId", workOrder, "plannedOutputQty", quantity), 200).path("productionRunId").asText();
        call(DEMO_OWNER, post("/production-runs/" + run + "/items"), Map.of("itemId", item, "inventoryId", inventoryId, "lotId", lotId,
            "direction", "output", "unit", "ea", "plannedQty", quantity, "actualQty", quantity), 200);
    }

    private JsonNode order(String project, String customer, String item, int quantity, LocalDate today) throws Exception {
        return call(DEMO_OWNER, post("/sales-orders"), Map.of("projectId", project, "partnerId", customer, "orderDate", today.toString(),
            "lines", List.of(Map.of("itemId", item, "quantity", quantity, "unitPrice", 1000))), 200);
    }

    private void confirm(String orderId) throws Exception {
        call(DEMO_OWNER, post("/sales-orders/" + orderId + "/confirm"), Map.of("expectedVersion", 0), 200);
    }

    private static Map<String, Object> hold(String orderId, List<Map<String, Object>> lines) {
        return Map.of("salesOrderId", orderId, "requestId", "hold-" + UUID.randomUUID(), "lines", lines);
    }

    private static Map<String, Object> ship(String orderId, LocalDate on, String lineId, String inventoryId, String quantity) {
        return Map.of("salesOrderId", orderId, "shippedOn", on.toString(), "requestId", "ship-" + UUID.randomUUID(),
            "lines", List.of(pick(lineId, inventoryId, quantity)));
    }

    private static Map<String, Object> pick(String orderLineId, String inventoryId, String quantity) {
        return Map.of("orderLineId", orderLineId, "inventoryId", inventoryId, "quantity", new BigDecimal(quantity));
    }

    private static List<String> ids(JsonNode list, String field) {
        List<String> found = new ArrayList<>();
        list.forEach(one -> found.add(one.path(field).asText()));
        return found;
    }

    private String item(String projectId, String code, boolean lots) throws Exception {
        return call(DEMO_OWNER, post("/items"), Map.of("projectId", projectId, "itemCode", code, "itemName", code.toLowerCase(),
            "itemType", "finished_good", "unitId", "unit_ea", "lotManageYn", lots ? "Y" : "N"), 200).path("itemId").asText();
    }

    private String lotStock(String projectId, String itemId, String lotNo, LocalDate expiry, int quantity, String location) throws Exception {
        String lot = call(DEMO_OWNER, post("/lots"), Map.of("projectId", projectId, "itemId", itemId, "lotNo", lotNo,
            "expiryDate", expiry.toString()), 200).path("lotId").asText();
        return call(DEMO_OWNER, post("/inventories"), Map.of("projectId", projectId, "itemId", itemId, "quantity", quantity,
            "location", location, "lotId", lot), 200).path("inventoryId").asText();
    }

    private void assertQuantity(String inventoryId, String expected) throws Exception {
        assertDecimal(expected, call(DEMO_OWNER, get("/inventories/" + inventoryId), null, 200).path("quantity"));
    }

    private void assertReserved(String inventoryId, String expected) throws Exception {
        assertDecimal(expected, call(DEMO_OWNER, get("/inventories/" + inventoryId), null, 200).path("reservedQuantity"));
    }

    private static void assertDecimal(String expected, JsonNode actual) {
        assertEquals(0, new BigDecimal(expected).compareTo(actual.decimalValue()), actual.toString());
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
