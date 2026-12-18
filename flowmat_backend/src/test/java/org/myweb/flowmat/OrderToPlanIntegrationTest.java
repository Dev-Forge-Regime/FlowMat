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
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * Planning production from a sales order line (docs/architecture/adr/ADR-055-order-to-plan.md), in a project of its own: the
 * targets are the published output ports of the item; a confirmed plan's work order names the line, and the order shows it.
 */
@AutoConfigureMockMvc
class OrderToPlanIntegrationTest extends IntegrationTestSupport {
    private static final String DEMAND = "sales_order_line";

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;

    @Test
    void aConfirmedOrderLinePlansAWorkOrderThatNamesIt() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = project("Order to plan " + tag);
        String bread = item(project, "OP-BREAD-" + tag);
        String cake = item(project, "OP-CAKE-" + tag);
        Flow breadFlow = flow(project, "Bake bread " + tag, bread, true);
        flow(project, "Draft bread " + tag, bread, false);
        Flow cakeFlow = flow(project, "Bake cake " + tag, cake, true);

        // The targets for bread: the published flow's end port only.
        JsonNode targets = call(DEMO_OWNER, get("/plan-targets").param("projectId", project).param("itemId", bread), null, 200);
        assertEquals(1, targets.size(), targets.toString());
        assertEquals(breadFlow.port, targets.get(0).path("processIoId").asText());
        assertEquals(breadFlow.revision, targets.get(0).path("revisionId").asText());
        assertTrue(targets.get(0).path("terminal").asBoolean());
        call(DEMO_OWNER, get("/plan-targets").param("projectId", project), null, 400);

        String customer = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag,
            "customer", true), 200).path("partnerId").asText();
        JsonNode order = call(DEMO_OWNER, post("/sales-orders"), Map.of("projectId", project, "partnerId", customer,
            "orderDate", "2041-09-01", "dueDate", "2041-09-20", "lines", List.of(Map.of("itemId", bread, "quantity", 8, "unitPrice", 1000))), 200);
        String orderId = order.path("salesOrderId").asText();
        String line = order.path("lines").get(0).path("lineId").asText();

        // A quote is not a demand yet.
        refused(breadFlow, confirm(breadFlow, 8, line, DEMAND), "The demand is not an open one of this project.");
        call(DEMO_OWNER, post("/sales-orders/" + orderId + "/confirm"), Map.of("expectedVersion", 0), 200);

        // Refused: another item's plan for this line, a demand type nobody holds.
        refused(cakeFlow, confirm(cakeFlow, 8, line, DEMAND), order.path("orderNumber").asText() + " line 1 asks for another item than this plan brings.");
        refused(breadFlow, confirm(breadFlow, 8, line, "web_order"), "Demand type web_order is not known.");
        assertEquals(0, workOrdersFor(line));

        // Confirmed for the line: the work order names it, and a repeat makes no second one.
        Map<String, Object> body = confirm(breadFlow, 8, line, DEMAND);
        JsonNode confirmed = call(DEMO_OWNER, post("/workflows/" + breadFlow.workflow + "/plan-confirmations"), body, 200);
        String workOrder = confirmed.path("workOrderId").asText();
        call(DEMO_OWNER, post("/workflows/" + breadFlow.workflow + "/plan-confirmations"), body, 200);
        assertEquals(1, workOrdersFor(line));
        assertEquals(workOrder, jdbc.queryForObject("select work_order_id from work_order where demand_type = ? and demand_id = ?",
            String.class, DEMAND, line));
        assertTrue(jdbc.queryForObject("select work_order_title from work_order where work_order_id = ?", String.class, workOrder)
            .endsWith("for " + order.path("orderNumber").asText() + " line 1"));

        // The work order is promised for the order's due date, not for its plan's end (MES-1).
        JsonNode made = call(DEMO_OWNER, get("/work-orders/" + workOrder), null, 200);
        assertEquals("2041-09-20", made.path("dueDate").asText());
        assertEquals(0, made.path("version").asLong());

        // An edit on the version it was opened on moves the due date; a second edit on that older version is refused, 409.
        Map<String, Object> edit = new HashMap<>();
        edit.put("workOrderTitle", made.path("workOrderTitle").asText());
        edit.put("workflowId", breadFlow.workflow);
        edit.put("targetItemId", bread);
        edit.put("targetQuantity", 8);
        edit.put("dueDate", "2041-09-18");
        edit.put("expectedVersion", 0);
        JsonNode edited = call(DEMO_OWNER, put("/work-orders/" + workOrder), edit, 200);
        assertEquals("2041-09-18", edited.path("dueDate").asText());
        assertEquals(1, edited.path("version").asLong());
        edit.put("dueDate", "2041-09-25");
        call(DEMO_OWNER, put("/work-orders/" + workOrder), edit, 409);
        assertEquals("2041-09-18", call(DEMO_OWNER, get("/work-orders/" + workOrder), null, 200).path("dueDate").asText());

        // V168's fill of existing orders: an order made for a line takes its order's due date; one made by hand keeps none.
        String byHand = call(DEMO_OWNER, post("/work-orders"), Map.of("projectId", project, "workOrderTitle", "By hand " + tag), 200)
            .path("workOrderId").asText();
        jdbc.update("update work_order set due_date = null where work_order_id in (?, ?)", workOrder, byHand);
        String migration = new String(getClass().getResourceAsStream("/db/migration/V168__work_order_due_date.sql").readAllBytes(),
            java.nio.charset.StandardCharsets.UTF_8);
        jdbc.update(migration.substring(migration.indexOf("UPDATE work_order")));
        assertEquals(java.sql.Date.valueOf("2041-09-20"),
            jdbc.queryForObject("select due_date from work_order where work_order_id = ?", java.sql.Date.class, workOrder));
        assertEquals(null, jdbc.queryForObject("select due_date from work_order where work_order_id = ?", java.sql.Date.class, byHand));

        // The order shows the work order made for its line.
        JsonNode shown = call(DEMO_OWNER, get("/sales-orders/" + orderId), null, 200).path("lines").get(0).path("workOrders");
        assertEquals(1, shown.size());
        assertEquals(workOrder, shown.get(0).path("workOrderId").asText());
        assertEquals(0, new BigDecimal("8").compareTo(shown.get(0).path("targetQuantity").decimalValue()));
        JsonNode listed = call(DEMO_OWNER, get("/sales-orders").param("projectId", project), null, 200);
        assertEquals(workOrder, listed.get(0).path("lines").get(0).path("workOrders").get(0).path("workOrderId").asText());

        // Another project's line is not a demand here.
        String other = project("Other plan " + tag);
        String otherBread = item(other, "OP-OBREAD-" + tag);
        Flow otherFlow = flow(other, "Other bake " + tag, otherBread, true);
        refused(otherFlow, confirm(otherFlow, 1, line, DEMAND), "The demand is not an open one of this project.");
    }

    private record Flow(String workflow, String port, String revision) {
    }

    /** A one-step flow bringing the item at its output port, published or not. */
    private Flow flow(String projectId, String name, String itemId, boolean publish) throws Exception {
        String workflow = call(DEMO_OWNER, post("/workflows"), Map.of("projectId", projectId, "workflowName", name), 200).path("workflowId").asText();
        String node = call(DEMO_OWNER, post("/processes"), Map.of("workflowId", workflow, "processName", "Make", "nodeType", "process"), 200)
            .path("processId").asText();
        String port = call(DEMO_OWNER, post("/process-ios"), Map.of("processId", node, "direction", "output", "itemId", itemId,
            "quantity", 1, "unit", "ea", "resourceType", "product"), 200).path("processIoId").asText();
        call(DEMO_OWNER, put("/processes/" + node + "/requirements"), Map.of("requirements", List.of(Map.of("kind", "time", "amount", 5))), 200);
        String revision = publish ? call(DEMO_OWNER, post("/workflows/" + workflow + "/revisions"), null, 200).path("workflowRevisionId").asText() : null;
        return new Flow(workflow, port, revision);
    }

    private Map<String, Object> confirm(Flow flow, int quantity, String lineId, String demandType) throws Exception {
        Map<String, Object> target = Map.of("processIoId", flow.port, "quantity", quantity);
        JsonNode plan = call(DEMO_OWNER, post("/workflows/" + flow.workflow + "/plan-previews"), Map.of("target", target), 200);
        Map<String, Object> body = new HashMap<>();
        body.put("target", target);
        body.put("basis", mapper.convertValue(plan.path("basis"), Map.class));
        body.put("requestId", "op-" + UUID.randomUUID());
        body.put("demand", Map.of("type", demandType, "id", lineId));
        // A one-step flow with nothing coming in still lists what it lacks; the draft purchase order goes to this supplier.
        body.put("supplierName", "Any supplier");
        return body;
    }

    private void refused(Flow flow, Map<String, Object> body, String message) throws Exception {
        var response = mvc.perform(post("/workflows/" + flow.workflow + "/plan-confirmations")
            .header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))
            .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body))).andReturn().getResponse();
        assertEquals(400, response.getStatus(), response.getContentAsString());
        assertEquals(message, mapper.readTree(response.getContentAsString()).path("message").asText());
    }

    private int workOrdersFor(String lineId) {
        Integer found = jdbc.queryForObject("select count(*) from work_order where demand_id = ?", Integer.class, lineId);
        return found == null ? 0 : found;
    }

    private String project(String name) throws Exception {
        return call(DEMO_OWNER, post("/projects"), Map.of("projectName", name, "ownerId", DEMO_OWNER), 200).path("projectId").asText();
    }

    private String item(String projectId, String code) throws Exception {
        return call(DEMO_OWNER, post("/items"), Map.of("projectId", projectId, "itemCode", code, "itemName", code.toLowerCase(),
            "itemType", "finished_good", "unitId", "unit_ea"), 200).path("itemId").asText();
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
