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
 * 수주 손익(docs/architecture/adr/ADR-077-sales-margins.md), 프로젝트 하나 안에서: 만든 LOT는 그 실행의 단위 원가, 산 LOT는 품목
 * 단가로 원가가 되고, 되돌아온 수량은 매출과 원가에서 빠지며, 기간 밖의 출하는 세지 않고, 소유자만 본다. 읽어도 재고는 그대로다.
 */
@AutoConfigureMockMvc
class SalesMarginIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;

    @Test
    void shippedLotsCostWhatTheirRunOrPriceSays() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Margin " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        LocalDate today = calendar.today(project);
        String flour = call(DEMO_OWNER, post("/items"), Map.of("projectId", project, "itemCode", "FL-" + tag, "itemName", "flour",
            "itemType", "raw_material", "unitId", "unit_ea", "lotManageYn", "N", "unitCost", 200), 200).path("itemId").asText();
        String bread = call(DEMO_OWNER, post("/items"), Map.of("projectId", project, "itemCode", "BR-" + tag, "itemName", "bread",
            "itemType", "finished_good", "unitId", "unit_ea", "lotManageYn", "Y", "unitCost", 300), 200).path("itemId").asText();
        String flourShelf = call(DEMO_OWNER, post("/inventories"), Map.of("projectId", project, "itemId", flour, "quantity", 100,
            "location", "R1"), 200).path("inventoryId").asText();
        String made = lotStock(project, bread, "MADE-" + tag, 1, "B1");
        String madeLot = jdbc.queryForObject("select lot_id from inventory where inventory_id = ?", String.class, made);
        String bought = lotStock(project, bread, "BUY-" + tag, 5, "B2");
        String bakery = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag,
            "customer", true), 200).path("partnerId").asText();

        // 6개를 1,000에 판다.
        JsonNode order = call(DEMO_OWNER, post("/sales-orders"), Map.of("projectId", project, "partnerId", bakery,
            "orderDate", today.toString(), "lines", List.of(Map.of("itemId", bread, "quantity", 6, "unitPrice", 1000))), 200);
        String orderId = order.path("salesOrderId").asText();
        String line = order.path("lines").get(0).path("lineId").asText();
        call(DEMO_OWNER, post("/sales-orders/" + orderId + "/confirm"), Map.of("expectedVersion", 0), 200);

        // 실행 하나가 밀가루 10(2,000)과 오븐 20분(시간당 60, 20)으로 빵 4를 만든다: 하나에 505(ADR-078).
        String run = madeBy(project, bread, line, made, madeLot, 4);
        call(DEMO_OWNER, post("/production-runs/" + run + "/items"), Map.of("itemId", flour, "inventoryId", flourShelf,
            "direction", "input", "unit", "ea", "plannedQty", 10, "actualQty", 10), 200);
        String oven = call(DEMO_OWNER, post("/equipments"), Map.of("projectId", project, "equipmentName", "Oven " + tag,
            "equipmentType", "machine", "details", Map.of("capacityPerHour", 10)), 200).path("equipmentId").asText();
        call(DEMO_OWNER, put("/equipments/" + oven + "/hourly-cost"), Map.of("hourlyCost", 60, "expectedVersion", 0), 200);
        call(DEMO_OWNER, post("/production-runs/" + run + "/equipment-time"), Map.of("requestId", UUID.randomUUID().toString(),
            "runningMinutes", 20, "equipmentId", oven), 200);
        call(DEMO_OWNER, post("/production-runs/" + run + "/finish"), Map.of("actualOutputQty", 4), 200);
        assertEquals(run, jdbc.queryForObject("select production_run_id from lot_master where lot_id = ?", String.class, madeLot));

        // 만든 LOT에서 3, 산 LOT에서 2를 보낸다.
        JsonNode shipment = call(DEMO_OWNER, post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", today.toString(),
            "requestId", UUID.randomUUID().toString(), "lines", List.of(
                Map.of("orderLineId", line, "inventoryId", made, "quantity", 3),
                Map.of("orderLineId", line, "inventoryId", bought, "quantity", 2))), 200);
        JsonNode first = only(margins(project, null, null));
        assertDecimal("5000", first.path("revenue"));
        assertDecimal("2115", first.path("cost"));   // 3 × 505 + 2 × 300
        assertDecimal("2885", first.path("margin"));
        assertTrue(first.path("costComplete").asBoolean());
        assertEquals("mixed", first.path("lines").get(0).path("basis").asText());

        // 산 것 하나가 되돌아오면 매출 1,000과 원가 300이 빠진다.
        String boughtLine = null;
        for (JsonNode one : shipment.path("lines")) {
            if (one.path("inventoryId").asText().equals(bought)) boughtLine = one.path("lineId").asText();
        }
        Map<String, Object> back = new HashMap<>(Map.of("shipmentLineId", boughtLine, "quantity", BigDecimal.ONE,
            "returnedOn", today.toString(), "reason", "Torn bag", "replace", false, "requestId", "rt-" + UUID.randomUUID()));
        call(DEMO_OWNER, post("/sales-returns"), back, 200);
        BigDecimal stockBefore = jdbc.queryForObject("select sum(quantity) from inventory where project_id = ?", BigDecimal.class, project);
        JsonNode after = only(margins(project, today.toString(), today.toString()));
        assertDecimal("4000", after.path("revenue"));
        assertDecimal("1815", after.path("cost"));
        assertDecimal("2185", after.path("margin"));
        assertDecimal("4", after.path("lines").get(0).path("quantity"));
        assertEquals(0, stockBefore.compareTo(
            jdbc.queryForObject("select sum(quantity) from inventory where project_id = ?", BigDecimal.class, project)));

        // 기간 밖, 거꾸로 된 기간, 소유자가 아닌 사람.
        assertEquals(0, margins(project, today.plusDays(1).toString(), null).size());
        call(DEMO_OWNER, get("/sales-margins").param("projectId", project).param("from", today.toString())
            .param("to", today.minusDays(1).toString()), null, 400);
        call(member(project), get("/sales-margins").param("projectId", project), null, 403);
    }

    @Test
    void byProductLotsCostTheirItemPriceNotTheRunsMainProduct() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "By-product " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        LocalDate today = calendar.today(project);
        String flour = call(DEMO_OWNER, post("/items"), Map.of("projectId", project, "itemCode", "FL-" + tag, "itemName", "flour",
            "itemType", "raw_material", "unitId", "unit_ea", "lotManageYn", "N", "unitCost", 200), 200).path("itemId").asText();
        String bread = call(DEMO_OWNER, post("/items"), Map.of("projectId", project, "itemCode", "BR-" + tag, "itemName", "bread",
            "itemType", "finished_good", "unitId", "unit_ea", "lotManageYn", "Y", "unitCost", 300), 200).path("itemId").asText();
        String bran = call(DEMO_OWNER, post("/items"), Map.of("projectId", project, "itemCode", "BN-" + tag, "itemName", "bran",
            "itemType", "finished_good", "unitId", "unit_ea", "lotManageYn", "Y", "unitCost", 50), 200).path("itemId").asText();
        String husk = call(DEMO_OWNER, post("/items"), Map.of("projectId", project, "itemCode", "HU-" + tag, "itemName", "husk",
            "itemType", "finished_good", "unitId", "unit_ea", "lotManageYn", "Y"), 200).path("itemId").asText();
        String flourShelf = call(DEMO_OWNER, post("/inventories"), Map.of("projectId", project, "itemId", flour, "quantity", 100,
            "location", "R1"), 200).path("inventoryId").asText();
        String bom = call(DEMO_OWNER, post("/boms"), Map.of("projectId", project, "targetItemId", bread, "bomName", "Bread " + tag,
            "baseQuantity", 4, "baseUnit", "ea"), 200).path("bomId").asText();
        call(DEMO_OWNER, post("/boms/" + bom + "/lines"), Map.of("childItemId", flour, "quantity", 10, "unit", "ea"), 200);
        for (String output : List.of(bran, husk)) {
            call(DEMO_OWNER, post("/boms/" + bom + "/lines"), Map.of("childItemId", output, "quantity", 2, "unit", "ea",
                "lineType", "by_product"), 200);
        }
        call(DEMO_OWNER, post("/boms/" + bom + "/submit"), null, 200);
        call(DEMO_OWNER, post("/boms/" + bom + "/approve"), null, 200);
        String workflow = call(DEMO_OWNER, post("/workflows"), Map.of("projectId", project, "workflowName", "Bake " + tag), 200)
            .path("workflowId").asText();
        String run = call(DEMO_OWNER, post("/production-runs/start"), Map.of("projectId", project, "workflowId", workflow,
            "targetItemId", bread, "plannedOutputQty", 4, "bomId", bom), 200).path("productionRunId").asText();
        call(DEMO_OWNER, post("/production-runs/" + run + "/items"), Map.of("itemId", flour, "inventoryId", flourShelf,
            "direction", "input", "unit", "ea", "plannedQty", 10, "actualQty", 10), 200);

        // 밀가루 10(2,000)으로 빵 4(하나에 500)와 부산물 두 가지가 나온다.
        Map<String, String> shelves = new HashMap<>();
        for (String item : List.of(bread, bran, husk)) {
            String lot = call(DEMO_OWNER, post("/lots"), Map.of("projectId", project, "itemId", item, "lotNo", "L-" + item), 200)
                .path("lotId").asText();
            String shelf = call(DEMO_OWNER, post("/inventories"), Map.of("projectId", project, "itemId", item, "quantity", 1,
                "location", "B-" + shelves.size(), "lotId", lot), 200).path("inventoryId").asText();
            call(DEMO_OWNER, post("/production-runs/" + run + "/items"), Map.of("itemId", item, "inventoryId", shelf, "lotId", lot,
                "direction", "output", "unit", "ea", "plannedQty", 2, "actualQty", 2), 200);
            assertEquals(run, jdbc.queryForObject("select production_run_id from lot_master where lot_id = ?", String.class, lot));
            shelves.put(item, shelf);
        }
        call(DEMO_OWNER, post("/production-runs/" + run + "/finish"), Map.of("actualOutputQty", 4), 200);

        String buyer = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Buyer " + tag,
            "customer", true), 200).path("partnerId").asText();
        JsonNode order = call(DEMO_OWNER, post("/sales-orders"), Map.of("projectId", project, "partnerId", buyer,
            "orderDate", today.toString(), "lines", List.of(Map.of("itemId", bread, "quantity", 1, "unitPrice", 1000),
                Map.of("itemId", bran, "quantity", 2, "unitPrice", 100), Map.of("itemId", husk, "quantity", 1, "unitPrice", 100))), 200);
        String orderId = order.path("salesOrderId").asText();
        call(DEMO_OWNER, post("/sales-orders/" + orderId + "/confirm"), Map.of("expectedVersion", 0), 200);
        call(DEMO_OWNER, post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", today.toString(),
            "requestId", UUID.randomUUID().toString(), "lines", List.of(
                Map.of("orderLineId", order.path("lines").get(0).path("lineId").asText(), "inventoryId", shelves.get(bread), "quantity", 1),
                Map.of("orderLineId", order.path("lines").get(1).path("lineId").asText(), "inventoryId", shelves.get(bran), "quantity", 2),
                Map.of("orderLineId", order.path("lines").get(2).path("lineId").asText(), "inventoryId", shelves.get(husk), "quantity", 1))),
            200);

        JsonNode margin = only(margins(project, null, null));
        JsonNode breadLine = margin.path("lines").get(0);
        assertDecimal("500", breadLine.path("cost"));
        assertEquals("production", breadLine.path("basis").asText());
        JsonNode branLine = margin.path("lines").get(1);
        assertDecimal("100", branLine.path("cost"));   // 2 × 품목 단가 50
        assertEquals("unit_cost", branLine.path("basis").asText());
        assertTrue(branLine.path("costComplete").asBoolean());
        JsonNode huskLine = margin.path("lines").get(2);   // 품목 단가가 없으면 모른다.
        assertEquals("unknown", huskLine.path("basis").asText());
        assertFalse(huskLine.path("costComplete").asBoolean());
        assertDecimal("600", margin.path("cost"));
        assertFalse(margin.path("costComplete").asBoolean());
    }

    private JsonNode margins(String project, String from, String to) throws Exception {
        MockHttpServletRequestBuilder request = get("/sales-margins").param("projectId", project);
        if (from != null) request.param("from", from);
        if (to != null) request.param("to", to);
        return call(DEMO_OWNER, request, null, 200);
    }

    private static JsonNode only(JsonNode list) {
        assertEquals(1, list.size(), list.toString());
        return list.get(0);
    }

    /** A work order for the line from a one-step flow, approved, whose actual run records the output into the LOT; the run id. */
    private String madeBy(String project, String item, String lineId, String inventoryId, String lotId, int quantity) throws Exception {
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
        body.put("requestId", "mg-" + UUID.randomUUID());
        body.put("demand", Map.of("type", "sales_order_line", "id", lineId));
        body.put("supplierName", "Any supplier");
        String workOrder = call(DEMO_OWNER, post("/workflows/" + workflow + "/plan-confirmations"), body, 200).path("workOrderId").asText();
        call(DEMO_OWNER, post("/work-orders/" + workOrder + "/approve"), null, 200);
        String run = call(DEMO_OWNER, post("/production-runs/start"), Map.of("projectId", project, "workflowId", workflow,
            "workOrderId", workOrder, "plannedOutputQty", quantity), 200).path("productionRunId").asText();
        call(DEMO_OWNER, post("/production-runs/" + run + "/items"), Map.of("itemId", item, "inventoryId", inventoryId, "lotId", lotId,
            "direction", "output", "unit", "ea", "plannedQty", quantity, "actualQty", quantity), 200);
        return run;
    }

    private String lotStock(String projectId, String itemId, String lotNo, int quantity, String location) throws Exception {
        String lot = call(DEMO_OWNER, post("/lots"), Map.of("projectId", projectId, "itemId", itemId, "lotNo", lotNo), 200)
            .path("lotId").asText();
        return call(DEMO_OWNER, post("/inventories"), Map.of("projectId", projectId, "itemId", itemId, "quantity", quantity,
            "location", location, "lotId", lot), 200).path("inventoryId").asText();
    }

    private static void assertDecimal(String expected, JsonNode actual) {
        assertEquals(0, new BigDecimal(expected).compareTo(actual.decimalValue()), actual.toString());
    }

    /** A new editor of a project: may write, is not the owner. */
    private String member(String projectId) {
        String id = UUID.randomUUID().toString();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", id, id + "@test.local", DEMO_OWNER);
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
