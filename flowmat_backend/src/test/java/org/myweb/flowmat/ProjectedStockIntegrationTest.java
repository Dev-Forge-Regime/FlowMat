package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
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
 * Projected stock and the day a quantity can be promised (docs/architecture/adr/ADR-114-projected-stock.md): what is free, what
 * arrives and what leaves, and that a promise never takes what a later order needs.
 */
@AutoConfigureMockMvc
class ProjectedStockIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;
    private String project;
    private LocalDate today;
    private String bread;
    private String bakery;
    private String workflow;

    @Test
    void aPromiseLeavesLaterOrdersWhole() throws Exception {
        start();
        String stock = stock(10);
        assertThat(earliest(10)).isEqualTo(today.toString());
        assertThat(earliest(11)).isNull();

        // 8 leave in 5 days and 20 arrive in 9: only 2 can go before that, though 10 are on the shelf today.
        JsonNode order = order(today.plusDays(5), 8);
        purchase(today.plusDays(9), 20);
        JsonNode stockNow = projected(3);
        assertThat(stockNow.path("available").decimalValue()).isEqualByComparingTo("10");
        assertThat(stockNow.path("moves").findValuesAsText("number")).containsExactly("SO-0001", "PO-0001");
        assertThat(stockNow.path("moves").get(0).path("balance").decimalValue()).isEqualByComparingTo("2");
        assertThat(stockNow.path("moves").get(1).path("balance").decimalValue()).isEqualByComparingTo("22");
        assertThat(stockNow.path("earliestShipOn").asText()).isEqualTo(today.plusDays(9).toString());
        assertThat(earliest(2)).isEqualTo(today.toString());
        assertThat(earliest(22)).isEqualTo(today.plusDays(9).toString());
        assertThat(earliest(23)).isNull();

        // Held for the order: it is off the shelf and no longer leaves, so what can be promised is the same.
        send(post("/sales-order-reservations"), Map.of("salesOrderId", order.path("salesOrderId").asText(), "requestId", id(), "lines",
            List.of(Map.of("orderLineId", order.path("lines").get(0).path("lineId").asText(), "inventoryId", stock, "quantity", 8))));
        assertThat(projected(null).path("available").decimalValue()).isEqualByComparingTo("2");
        assertThat(projected(null).path("moves").findValuesAsText("number")).containsExactly("PO-0001");
        assertThat(earliest(2)).isEqualTo(today.toString());
        assertThat(earliest(3)).isEqualTo(today.plusDays(9).toString());
    }

    @Test
    void whatHasNoDayIsNotPromised() throws Exception {
        start();
        stock(5);
        order(null, 3);
        order(today.minusDays(2), 4);
        purchase(null, 50);
        purchase(today.minusDays(1), 60);
        JsonNode found = projected(1);
        // Both orders count today; neither purchase counts at all.
        assertThat(found.path("moves").findValuesAsText("date")).containsExactly(today.toString(), today.toString());
        assertThat(found.path("shortOn").asText()).isEqualTo(today.toString());
        assertThat(found.path("uncertain").findValuesAsText("number")).containsExactly("PO-0001", "PO-0002");
        assertThat(found.path("earliestShipOn").isNull()).isTrue();

        // What arrives on a day is there for what leaves that day.
        purchase(today, 2);
        assertThat(projected(null).path("shortOn").isNull()).isTrue();
    }

    /** What an open work order will put in leaves on its start day, less what is allocated to it or in its run already. */
    @Test
    void openWorkOrdersTakeTheirMaterial() throws Exception {
        start();
        String stock = stock(10);
        String toast = item("toast");
        String bom = bom(toast, bread, 1);
        // 6 on day 4, and 2 whose day has gone by.
        String later = workOrder(toast, bom, 6, today.plusDays(4), null, true);
        String late = workOrder(toast, bom, 2, today.minusDays(3), null, true);
        JsonNode found = projected(3);
        assertThat(found.path("moves").findValuesAsText("kind")).containsExactly("work_order", "work_order");
        assertThat(found.path("moves").findValuesAsText("documentId")).containsExactly(late, later);
        assertThat(found.path("moves").findValuesAsText("date")).containsExactly(today.toString(), today.plusDays(4).toString());
        assertThat(found.path("moves").get(1).path("balance").decimalValue()).isEqualByComparingTo("2");
        assertThat(found.path("earliestShipOn").isNull()).isTrue();
        assertThat(earliest(2)).isEqualTo(today.toString());

        // Allocated: off the free stock and off the need, so what can be promised is the same.
        send(post("/work-orders/" + later + "/allocations"), Map.of("lines", List.of(Map.of("itemId", bread, "quantity", 5))));
        found = projected(3);
        assertThat(found.path("available").decimalValue()).isEqualByComparingTo("5");
        assertThat(found.path("moves").get(1).path("quantity").decimalValue()).isEqualByComparingTo("-1");
        assertThat(found.path("earliestShipOn").isNull()).isTrue();
        assertThat(earliest(2)).isEqualTo(today.toString());

        // Put into its run: 3 of the 5 leave the shelf and the allocation, and the need stays 1.
        String run = send(post("/production-runs/start"), Map.of("projectId", project, "workflowId", workflow(), "plannedOutputQty", 6,
            "workOrderId", later)).path("productionRunId").asText();
        send(post("/production-runs/" + run + "/items"), Map.of("direction", "input", "itemId", bread, "inventoryId", stock,
            "plannedQty", 3, "actualQty", 3, "unit", "kg"));
        found = projected(3);
        assertThat(found.path("available").decimalValue()).isEqualByComparingTo("5");
        assertThat(found.path("moves").get(1).path("quantity").decimalValue()).isEqualByComparingTo("-1");

        // Cancelled, it takes nothing. A draft does, with no day today; one whose BOM cannot be used is named.
        send(post("/work-orders/" + late + "/cancel"), null);
        workOrder(toast, bom, 1, null, null, false);
        String bun = item("bun");
        workOrder(bun, bomOf(bun, bread, 1, false), 1, null, null, false);
        found = projected(null);
        assertThat(found.path("moves").findValuesAsText("date")).containsExactly(today.toString(), today.plusDays(4).toString());
        assertThat(found.path("moves").get(0).path("documentDate").isNull()).isTrue();
        assertThat(found.path("uncountedWorkOrders")).hasSize(1);
    }

    /** What is made for no order line is shown and never promised, even with a planned end. */
    @Test
    void outputForNoOrderLineIsNotPromised() throws Exception {
        start();
        String made = workOrder(bread, null, 30, today, today.plusDays(2), true);
        JsonNode found = projected(1);
        assertThat(found.path("moves")).isEmpty();
        assertThat(found.path("uncertain").findValuesAsText("documentId")).containsExactly(made);
        assertThat(found.path("uncertain").get(0).path("kind").asText()).isEqualTo("work_order");
        assertThat(found.path("uncertain").get(0).path("quantity").decimalValue()).isEqualByComparingTo("30");
        assertThat(found.path("uncertain").get(0).path("documentDate").asText()).isEqualTo(today.plusDays(2).toString());
        assertThat(found.path("earliestShipOn").isNull()).isTrue();
    }

    /** A LOT covers only what leaves before it expires, free or held, and what is left of it goes on a line of its own. */
    @Test
    void aLotThatExpiresCoversNothingAfter() throws Exception {
        start();
        bread = send(post("/items"), Map.of("projectId", project, "itemCode", "LT-" + id().substring(0, 8), "itemName", "bread", "itemType",
            "raw_material", "unitId", "unit_kg", "lotManageYn", "Y")).path("itemId").asText();
        String soon = lot("L-SOON", today.plusDays(3), 6);
        lot("L-LATE", today.plusDays(90), 5);
        JsonNode order = order(today.plusDays(5), 4);
        JsonNode found = projected(6);
        assertThat(found.path("available").decimalValue()).isEqualByComparingTo("11");
        assertThat(found.path("moves").findValuesAsText("number")).startsWith("L-SOON", "SO-0001");
        assertThat(found.path("moves").get(0).path("kind").asText()).isEqualTo("expiry");
        assertThat(found.path("moves").get(0).path("date").asText()).isEqualTo(today.plusDays(4).toString());
        assertThat(found.path("moves").get(0).path("quantity").decimalValue()).isEqualByComparingTo("-6");
        assertThat(found.path("moves").get(1).path("balance").decimalValue()).isEqualByComparingTo("1");
        // 7 can go while the first LOT is good; 8 would take from the order.
        assertThat(found.path("shipWindows").get(0).path("to").asText()).isEqualTo(today.plusDays(3).toString());
        assertThat(earliest(7)).isEqualTo(today.toString());
        assertThat(earliest(8)).isNull();

        // Held in a LOT that is gone by then: the order still needs all 4 from elsewhere.
        send(post("/sales-order-reservations"), Map.of("salesOrderId", order.path("salesOrderId").asText(), "requestId", id(), "lines",
            List.of(Map.of("orderLineId", order.path("lines").get(0).path("lineId").asText(), "inventoryId", soon, "quantity", 4))));
        found = projected(3);
        assertThat(found.path("available").decimalValue()).isEqualByComparingTo("7");
        assertThat(found.path("moves").get(1).path("quantity").decimalValue()).isEqualByComparingTo("-4");
        assertThat(earliest(4)).isNull();
    }

    @Test
    void badQuestionsAreRefused() throws Exception {
        start();
        assertThat(status(DEMO_OWNER, get("/projected-stock").param("projectId", project))).isEqualTo(400);
        assertThat(status(DEMO_OWNER, get("/projected-stock").param("projectId", project).param("itemId", "nothing"))).isEqualTo(404);
        assertThat(status(DEMO_OWNER, ask("0"))).isEqualTo(400);
        String other = id();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", other, other + "@test.local", DEMO_OWNER);
        assertThat(status(other, ask("1"))).isIn(403, 404);
    }

    private void start() throws Exception {
        String tag = id().substring(0, 8);
        project = send(post("/projects"), Map.of("projectName", "Projected " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        today = calendar.today(project);
        send(put("/billing-profiles/" + project), Map.of("companyName", "Projected " + tag, "businessNumber", "123-45-67891"));
        bread = send(post("/items"), Map.of("projectId", project, "itemCode", "PS-" + tag, "itemName", "bread", "itemType", "raw_material",
            "unitId", "unit_kg")).path("itemId").asText();
        bakery = send(post("/partners"), Map.of("projectId", project, "partnerName", "Bakery", "customer", true)).path("partnerId").asText();
        send(post("/partners"), Map.of("projectId", project, "partnerName", "Mill", "customer", false, "supplier", true));
    }

    private String stock(int quantity) throws Exception {
        return send(post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", quantity, "location", "FG"))
            .path("inventoryId").asText();
    }

    private String lot(String lotNo, LocalDate expiry, int quantity) throws Exception {
        String lot = send(post("/lots"), Map.of("projectId", project, "itemId", bread, "lotNo", lotNo, "expiryDate", expiry.toString()))
            .path("lotId").asText();
        return send(post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", quantity, "location", lotNo, "lotId", lot))
            .path("inventoryId").asText();
    }

    private String item(String name) throws Exception {
        return send(post("/items"), Map.of("projectId", project, "itemCode", name + id().substring(0, 8), "itemName", name, "itemType",
            "finished_good", "unitId", "unit_kg")).path("itemId").asText();
    }

    private String bom(String target, String material, int each) throws Exception {
        return bomOf(target, material, each, true);
    }

    private String bomOf(String target, String material, int each, boolean approve) throws Exception {
        String bom = send(post("/boms"), Map.of("projectId", project, "targetItemId", target, "bomName", "B" + id().substring(0, 8),
            "baseQuantity", 1, "baseUnit", "kg")).path("bomId").asText();
        send(post("/boms/" + bom + "/lines"), Map.of("childItemId", material, "quantity", each, "unit", "kg"));
        if (approve) {
            send(post("/boms/" + bom + "/submit"), null);
            send(post("/boms/" + bom + "/approve"), null);
        }
        return bom;
    }

    private String workflow() throws Exception {
        if (workflow == null) {
            workflow = send(post("/workflows"), Map.of("projectId", project, "workflowName", "Oven")).path("workflowId").asText();
        }
        return workflow;
    }

    private String workOrder(String target, String bom, int quantity, LocalDate start, LocalDate end, boolean approve) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("projectId", project, "workOrderTitle", "Make", "workflowId", workflow(),
            "targetItemId", target, "targetQuantity", quantity));
        body.put("bomId", bom);
        body.put("plannedStartAt", at(start));
        body.put("plannedEndAt", at(end));
        String order = send(post("/work-orders"), body).path("workOrderId").asText();
        if (approve) {
            send(post("/work-orders/" + order + "/approve"), null);
        }
        return order;
    }

    private String at(LocalDate day) {
        return day == null ? null : day.atTime(12, 0).atZone(calendar.zone(project)).toOffsetDateTime().toString();
    }

    private JsonNode order(LocalDate due, int quantity) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("projectId", project, "partnerId", bakery, "orderDate", today.minusDays(9).toString(),
            "lines", List.of(Map.of("itemId", bread, "quantity", quantity, "unitPrice", 1000))));
        if (due != null) {
            body.put("dueDate", due.toString());
        }
        JsonNode quote = send(post("/sales-orders"), body);
        return send(post("/sales-orders/" + quote.path("salesOrderId").asText() + "/confirm"), Map.of("expectedVersion", 0));
    }

    private void purchase(LocalDate expected, int quantity) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("projectId", project, "supplierName", "Mill",
            "lines", List.of(Map.of("itemId", bread, "quantity", quantity, "unitPrice", 500))));
        if (expected != null) {
            body.put("expectedDate", expected.toString());
        }
        send(post("/purchase-orders/" + send(post("/purchase-orders"), body).path("purchaseOrderId").asText() + "/order"), null);
    }

    private MockHttpServletRequestBuilder ask(String quantity) {
        var request = get("/projected-stock").param("projectId", project).param("itemId", bread);
        return quantity == null ? request : request.param("quantity", quantity);
    }

    private JsonNode projected(Integer quantity) throws Exception {
        return send(ask(quantity == null ? null : quantity.toString()), null);
    }

    private String earliest(int quantity) throws Exception {
        return projected(quantity).path("earliestShipOn").textValue();
    }

    private static String id() {
        return UUID.randomUUID().toString();
    }

    private int status(String user, MockHttpServletRequestBuilder request) throws Exception {
        return mvc.perform(request.header("Authorization", "Bearer " + jwt.generateAccessToken(user))).andReturn().getResponse().getStatus();
    }

    private JsonNode send(MockHttpServletRequestBuilder request, Object body) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER));
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        }
        var response = mvc.perform(request).andReturn().getResponse();
        JsonNode parsed = mapper.readTree(response.getContentAsString());
        assertThat(response.getStatus()).as(parsed.path("message").asText()).isEqualTo(200);
        return parsed.path("data");
    }
}
