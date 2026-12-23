package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * Cancelling or closing a sales order together with the open work orders chosen (docs/architecture/adr/ADR-055-order-to-plan.md
 * decision 6), in a project of its own: all of them or nothing, by production's own cancel, and none unless they are chosen.
 */
@AutoConfigureMockMvc
class SalesOrderWorkOrderCancelIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;

    private String tag;
    private Shop shop;

    private record Shop(String project, String bread, String shelf, String customer, String workflow, String port) {
    }

    private record Order(String id, String number, String line) {
        String path() {
            return "/sales-orders/" + id;
        }
    }

    @BeforeEach
    void open() throws Exception {
        tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        shop = shop("Order end " + tag);
    }

    @Test
    void theChosenWorkOrdersAreCancelledWithTheOrderAndTheRestStayOpen() throws Exception {
        Order order = order(shop);
        String draft = workOrder(shop, order, 5);
        String approved = workOrder(shop, order, 3);
        String kept = workOrder(shop, order, 2);
        call(DEMO_OWNER, post("/work-orders/" + approved + "/approve"), null, 200);
        call(DEMO_OWNER, post("/sales-order-reservations"), Map.of("salesOrderId", order.id, "requestId", "oe-" + UUID.randomUUID(),
            "lines", List.of(Map.of("orderLineId", order.line, "inventoryId", shop.shelf, "quantity", 2))), 200);

        JsonNode open = call(DEMO_OWNER, get(order.path() + "/open-work-orders"), null, 200);
        assertEquals(3, open.size(), open.toString());
        for (JsonNode one : open) {
            assertTrue(one.path("blockedBy").isNull(), one.toString());
            assertEquals(0, one.path("producedQuantity").decimalValue().signum());
            assertEquals("OE-BREAD-" + tag, one.path("itemCode").asText());
        }
        assertDecimal("5", named(open, draft).path("targetQuantity"));
        assertEquals("approved", named(open, approved).path("status").asText());

        Map<String, Object> body = Map.of("expectedVersion", 1, "reason", "Customer stopped", "cancelWorkOrderIds", List.of(approved, draft));
        // An old version changes neither the order nor its work orders.
        call(DEMO_OWNER, post(order.path() + "/cancel"), Map.of("expectedVersion", 0, "reason", "Customer stopped",
            "cancelWorkOrderIds", List.of(draft)), 409);
        assertEquals("draft", status(draft));

        long moves = ledgerRows();
        JsonNode cancelled = call(DEMO_OWNER, post(order.path() + "/cancel"), body, 200);
        assertEquals("cancelled", cancelled.path("status").asText());
        assertEquals("cancelled", status(draft));
        assertEquals("cancelled", status(approved));
        assertEquals("draft", status(kept));
        // The ledger moved once: the held stock given back.
        assertEquals(moves + 1, ledgerRows());
        assertLedger();

        // The same request again answers the order as it is; one asking for a work order left open says it was not cancelled.
        assertEquals(cancelled.path("version").asLong(), call(DEMO_OWNER, post(order.path() + "/cancel"), body, 200).path("version").asLong());
        assertEquals(moves + 1, ledgerRows());
        call(DEMO_OWNER, post(order.path() + "/cancel"), Map.of("expectedVersion", 1, "reason", "Customer stopped",
            "cancelWorkOrderIds", List.of(kept)), 409);
        assertEquals("draft", status(kept));
    }

    @Test
    void aWorkOrderThatHasStartedIsShownWithWhatItMadeAndRefusesTheWhole() throws Exception {
        Order order = order(shop);
        String started = workOrder(shop, order, 5);
        String draft = workOrder(shop, order, 3);
        call(DEMO_OWNER, post("/work-orders/" + started + "/approve"), null, 200);
        String run = call(DEMO_OWNER, post("/production-runs/start"), Map.of("projectId", shop.project, "workflowId", shop.workflow,
            "workOrderId", started, "plannedOutputQty", 5), 200).path("productionRunId").asText();
        call(DEMO_OWNER, post("/production-runs/" + run + "/items"), Map.of("itemId", shop.bread, "inventoryId", shop.shelf,
            "direction", "output", "unit", "ea", "plannedQty", 3, "actualQty", 3), 200);

        JsonNode open = call(DEMO_OWNER, get(order.path() + "/open-work-orders"), null, 200);
        assertEquals("started", named(open, started).path("blockedBy").asText());
        assertDecimal("3", named(open, started).path("producedQuantity"));
        assertTrue(named(open, draft).path("blockedBy").isNull());

        // Chosen anyway, it refuses the close, and the draft chosen with it stays as it was.
        call(DEMO_OWNER, post(order.path() + "/close"), Map.of("expectedVersion", 1, "reason", "Enough",
            "cancelWorkOrderIds", List.of(draft, started)), 400);
        assertEquals("confirmed", call(DEMO_OWNER, get(order.path()), null, 200).path("status").asText());
        assertEquals("draft", status(draft));
        assertEquals("in_progress", status(started));

        // The draft alone goes with the close; the started one stays for people to finish.
        assertEquals("closed", call(DEMO_OWNER, post(order.path() + "/close"), Map.of("expectedVersion", 1, "reason", "Enough",
            "cancelWorkOrderIds", List.of(draft)), 200).path("status").asText());
        assertEquals("cancelled", status(draft));
        assertEquals("in_progress", status(started));
        assertLedger();
    }

    @Test
    void anotherOrdersOrProjectsWorkOrderIsRefusedAndOnlyTheOwnerCancelsThem() throws Exception {
        Order order = order(shop);
        String mine = workOrder(shop, order, 5);
        Order neighbour = order(shop);
        String theirs = workOrder(shop, neighbour, 4);
        Shop other = shop("Order end elsewhere " + tag);
        String elsewhere = workOrder(other, order(other), 4);

        for (String notOurs : List.of(theirs, elsewhere, "no-such-work-order")) {
            call(DEMO_OWNER, post(order.path() + "/cancel"), Map.of("expectedVersion", 1, "reason", "Stopped",
                "cancelWorkOrderIds", List.of(mine, notOurs)), 400);
        }
        assertEquals("draft", status(mine));
        assertEquals("draft", status(theirs));
        assertEquals("draft", status(elsewhere));

        // An editor may cancel the order, but production's cancel is the owner's.
        String editor = editor(shop.project);
        assertEquals("owner_only", call(editor, get(order.path() + "/open-work-orders"), null, 200).get(0).path("blockedBy").asText());
        call(editor, post(order.path() + "/cancel"), Map.of("expectedVersion", 1, "reason", "Stopped",
            "cancelWorkOrderIds", List.of(mine)), 403);
        assertEquals("confirmed", call(editor, get(order.path()), null, 200).path("status").asText());
        call(outsider(), get(order.path() + "/open-work-orders"), null, 403);

        // Nothing chosen: the order ends as it always has, and its work order stays open.
        assertEquals("cancelled", call(editor, post(order.path() + "/cancel"), Map.of("expectedVersion", 1, "reason", "Stopped"), 200)
            .path("status").asText());
        assertEquals("draft", status(mine));
        assertEquals("closed", call(DEMO_OWNER, post(neighbour.path() + "/close"), Map.of("expectedVersion", 1, "reason", "Enough",
            "cancelWorkOrderIds", List.of()), 200).path("status").asText());
        assertEquals("draft", status(theirs));
    }

    private Shop shop(String name) throws Exception {
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", name, "ownerId", DEMO_OWNER), 200).path("projectId").asText();
        String bread = call(DEMO_OWNER, post("/items"), Map.of("projectId", project, "itemCode", "OE-BREAD-" + tag, "itemName", "bread",
            "itemType", "finished_good", "unitId", "unit_ea", "lotManageYn", "N"), 200).path("itemId").asText();
        String shelf = call(DEMO_OWNER, post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 10,
            "location", "A1"), 200).path("inventoryId").asText();
        String customer = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag,
            "customer", true), 200).path("partnerId").asText();
        String workflow = call(DEMO_OWNER, post("/workflows"), Map.of("projectId", project, "workflowName", "Bake " + tag), 200)
            .path("workflowId").asText();
        String node = call(DEMO_OWNER, post("/processes"), Map.of("workflowId", workflow, "processName", "Bake", "nodeType", "process"), 200)
            .path("processId").asText();
        String port = call(DEMO_OWNER, post("/process-ios"), Map.of("processId", node, "direction", "output", "itemId", bread,
            "quantity", 1, "unit", "ea", "resourceType", "product"), 200).path("processIoId").asText();
        call(DEMO_OWNER, put("/processes/" + node + "/requirements"), Map.of("requirements", List.of(Map.of("kind", "time", "amount", 5))), 200);
        call(DEMO_OWNER, post("/workflows/" + workflow + "/revisions"), null, 200);
        return new Shop(project, bread, shelf, customer, workflow, port);
    }

    /** A confirmed order of ten, at version 1. */
    private Order order(Shop at) throws Exception {
        JsonNode order = call(DEMO_OWNER, post("/sales-orders"), Map.of("projectId", at.project, "partnerId", at.customer,
            "orderDate", "2041-09-01", "lines", List.of(Map.of("itemId", at.bread, "quantity", 10, "unitPrice", 1000))), 200);
        String id = order.path("salesOrderId").asText();
        call(DEMO_OWNER, post("/sales-orders/" + id + "/confirm"), Map.of("expectedVersion", 0), 200);
        return new Order(id, order.path("orderNumber").asText(), order.path("lines").get(0).path("lineId").asText());
    }

    /** A draft work order made by confirming a plan for the order's line. */
    private String workOrder(Shop at, Order order, int quantity) throws Exception {
        Map<String, Object> target = Map.of("processIoId", at.port, "quantity", quantity);
        JsonNode plan = call(DEMO_OWNER, post("/workflows/" + at.workflow + "/plan-previews"), Map.of("target", target), 200);
        Map<String, Object> body = new HashMap<>();
        body.put("target", target);
        body.put("basis", mapper.convertValue(plan.path("basis"), Map.class));
        body.put("requestId", "oe-" + UUID.randomUUID());
        body.put("demand", Map.of("type", "sales_order_line", "id", order.line));
        body.put("supplierName", "Any supplier");
        return call(DEMO_OWNER, post("/workflows/" + at.workflow + "/plan-confirmations"), body, 200).path("workOrderId").asText();
    }

    private static JsonNode named(JsonNode open, String workOrderId) {
        for (JsonNode one : open) {
            if (workOrderId.equals(one.path("workOrderId").asText())) return one;
        }
        throw new AssertionError(workOrderId + " is not in " + open);
    }

    private String status(String workOrderId) {
        return jdbc.queryForObject("select work_order_status from work_order where work_order_id = ?", String.class, workOrderId);
    }

    private long ledgerRows() {
        Long rows = jdbc.queryForObject("select count(*) from inventory_transaction t join inventory i on i.inventory_id = t.inventory_id "
            + "where i.project_id = ?", Long.class, shop.project);
        return rows == null ? 0 : rows;
    }

    /** Every record holds the sums of its ledger. */
    private void assertLedger() {
        assertEquals(0, jdbc.queryForObject("select count(*) from inventory i where i.project_id = ? and (i.quantity <> "
            + "(select coalesce(sum(t.quantity_delta), 0) from inventory_transaction t where t.inventory_id = i.inventory_id) "
            + "or coalesce(i.reserved_quantity, 0) <> "
            + "(select coalesce(sum(t.reserved_delta), 0) from inventory_transaction t where t.inventory_id = i.inventory_id))",
            Integer.class, shop.project));
    }

    private static void assertDecimal(String expected, JsonNode actual) {
        assertEquals(0, new BigDecimal(expected).compareTo(actual.decimalValue()), actual.toString());
    }

    private String outsider() {
        String id = UUID.randomUUID().toString();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", id, id + "@test.local", DEMO_OWNER);
        return id;
    }

    private String editor(String projectId) {
        String id = outsider();
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role) values(?,?,?,?)",
            UUID.randomUUID().toString(), projectId, id, "editor");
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
