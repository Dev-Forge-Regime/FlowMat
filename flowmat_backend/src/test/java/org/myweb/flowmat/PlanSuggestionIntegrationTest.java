package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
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
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * What confirmed orders still need made (docs/architecture/adr/ADR-065-order-plan-suggestions.md), in a project of its own: open
 * lines take, earliest due first, what their own open work orders will still make and then the free stock; the rest is to plan.
 * Reading it makes and holds nothing.
 */
@AutoConfigureMockMvc
class PlanSuggestionIntegrationTest extends IntegrationTestSupport {

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;

    @Test
    void openLinesNetTheirWorkOrdersThenTheStockEarliestDueFirst() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Suggest " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        String bread = call(DEMO_OWNER, post("/items"), Map.of("projectId", project, "itemCode", "PS-BREAD-" + tag, "itemName", "bread",
            "itemType", "finished_good", "unitId", "unit_ea", "lotManageYn", "Y"), 200).path("itemId").asText();
        String lot = call(DEMO_OWNER, post("/lots"), Map.of("projectId", project, "itemId", bread, "lotNo", "PS-" + tag), 200)
            .path("lotId").asText();
        String shelf = call(DEMO_OWNER, post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 5,
            "location", "A-1", "lotId", lot), 200).path("inventoryId").asText();
        String customer = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag,
            "customer", true), 200).path("partnerId").asText();

        // Due later, numbered first; due sooner; a quote, which asks for nothing yet.
        String later = order(project, customer, bread, 8, "2041-09-20", true);
        String sooner = order(project, customer, bread, 4, "2041-09-10", true);
        order(project, customer, bread, 50, "2041-09-01", false);

        // The order due sooner takes 4 of the 5 on the shelf; the later one gets the last 1 and has 7 to plan.
        JsonNode all = suggestions(project, null);
        assertEquals(2, all.size(), all.toString());
        assertEquals(sooner, all.get(0).path("salesOrderId").asText());
        assertLine(all.get(0), "4", "0", "4", "0");
        assertLine(all.get(1), "8", "0", "1", "7");

        // A work order of 5 for the later line: it will bring 5, so 2 are left to plan.
        String lineLater = all.get(1).path("lineId").asText();
        String workflow = call(DEMO_OWNER, post("/workflows"), Map.of("projectId", project, "workflowName", "Bake " + tag), 200)
            .path("workflowId").asText();
        String node = call(DEMO_OWNER, post("/processes"), Map.of("workflowId", workflow, "processName", "Bake", "nodeType", "process"), 200)
            .path("processId").asText();
        String port = call(DEMO_OWNER, post("/process-ios"), Map.of("processId", node, "direction", "output", "itemId", bread,
            "quantity", 1, "unit", "ea", "resourceType", "product"), 200).path("processIoId").asText();
        call(DEMO_OWNER, put("/processes/" + node + "/requirements"), Map.of("requirements", List.of(Map.of("kind", "time", "amount", 5))), 200);
        call(DEMO_OWNER, post("/workflows/" + workflow + "/revisions"), null, 200);
        Map<String, Object> target = Map.of("processIoId", port, "quantity", 5);
        JsonNode plan = call(DEMO_OWNER, post("/workflows/" + workflow + "/plan-previews"), Map.of("target", target), 200);
        Map<String, Object> body = new HashMap<>();
        body.put("target", target);
        body.put("basis", mapper.convertValue(plan.path("basis"), Map.class));
        body.put("requestId", "ps-" + UUID.randomUUID());
        body.put("demand", Map.of("type", "sales_order_line", "id", lineLater));
        body.put("supplierName", "Any supplier");
        String workOrder = call(DEMO_OWNER, post("/workflows/" + workflow + "/plan-confirmations"), body, 200).path("workOrderId").asText();
        JsonNode mine = suggestions(project, later);
        assertEquals(1, mine.size(), mine.toString());
        assertLine(mine.get(0), "8", "5", "1", "2");

        // It makes 3 into the shelf's LOT: 2 are still coming and the 3 made are stock; still 2 to plan, and reading changed nothing.
        call(DEMO_OWNER, post("/work-orders/" + workOrder + "/approve"), null, 200);
        String run = call(DEMO_OWNER, post("/production-runs/start"), Map.of("projectId", project, "workflowId", workflow,
            "workOrderId", workOrder, "plannedOutputQty", 5), 200).path("productionRunId").asText();
        call(DEMO_OWNER, post("/production-runs/" + run + "/items"), Map.of("itemId", bread, "inventoryId", shelf, "lotId", lot,
            "direction", "output", "unit", "ea", "plannedQty", 3, "actualQty", 3), 200);
        all = suggestions(project, null);
        assertLine(all.get(0), "4", "0", "4", "0");
        assertLine(all.get(1), "8", "2", "4", "2");
        assertEquals(0, new BigDecimal("8").compareTo(call(DEMO_OWNER, get("/inventories/" + shelf), null, 200).path("quantity").decimalValue()));

        // Refused without a project; another project's orders are not this one's.
        call(DEMO_OWNER, get("/sales-order-plan-suggestions"), null, 400);
        String outsider = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Elsewhere " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        assertEquals(0, suggestions(outsider, null).size());
    }

    private void assertLine(JsonNode line, String leftToShip, String coming, String fromStock, String toPlan) {
        assertEquals(0, new BigDecimal(leftToShip).compareTo(line.path("leftToShip").decimalValue()), line.toString());
        assertEquals(0, new BigDecimal(coming).compareTo(line.path("openWorkOrderQuantity").decimalValue()), line.toString());
        assertEquals(0, new BigDecimal(fromStock).compareTo(line.path("fromStock").decimalValue()), line.toString());
        assertEquals(0, new BigDecimal(toPlan).compareTo(line.path("toPlan").decimalValue()), line.toString());
    }

    private JsonNode suggestions(String project, String salesOrderId) throws Exception {
        MockHttpServletRequestBuilder request = get("/sales-order-plan-suggestions").param("projectId", project);
        if (salesOrderId != null) request.param("salesOrderId", salesOrderId);
        return call(DEMO_OWNER, request, null, 200);
    }

    private String order(String project, String customer, String item, int quantity, String due, boolean confirm) throws Exception {
        String id = call(DEMO_OWNER, post("/sales-orders"), Map.of("projectId", project, "partnerId", customer, "orderDate", "2041-09-01",
            "dueDate", due, "lines", List.of(Map.of("itemId", item, "quantity", quantity, "unitPrice", 1000))), 200).path("salesOrderId").asText();
        if (confirm) call(DEMO_OWNER, post("/sales-orders/" + id + "/confirm"), Map.of("expectedVersion", 0), 200);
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
