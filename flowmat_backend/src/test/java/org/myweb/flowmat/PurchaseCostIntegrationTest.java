package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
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
 * Freight and duty of bought goods (docs/architecture/adr/ADR-117-purchase-extra-costs.md): split over receipts, added to the
 * profit of the orders that shipped those LOTs, and seen nowhere else.
 */
@AutoConfigureMockMvc
class PurchaseCostIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;
    private String project;
    private String today;
    private String tag;
    private String flour;
    private String salt;
    private String bakery;

    @Test
    void shippedLotsBearTheirShareAndStockValueDoesNot() throws Exception {
        start();
        // 100 flour at 1,000 and 50 salt at 400: 50,000 freight splits 5 to 1.
        JsonNode order = received(Map.of(flour, 100, salt, 50), Map.of(flour, 1000, salt, 400), true);
        String flourReceipt = receipt(order, flour);
        String saltReceipt = receipt(order, salt);
        String flourStock = inventoryOf(flourReceipt);
        ship(flour, flourStock, 10);
        JsonNode before = margin();
        assertThat(before.path("cost").decimalValue()).isEqualByComparingTo("10000");
        BigDecimal stockValue = stockValue();

        Map<String, Object> freight = cost("one", 60000, "value", flourReceipt, saltReceipt);
        JsonNode recorded = send(post("/purchase-costs"), freight);
        assertThat(recorded.path("costNumber").asText()).isEqualTo("PC-0001");
        assertThat(share(recorded, flourReceipt)).isEqualByComparingTo("50000");
        assertThat(share(recorded, saltReceipt)).isEqualByComparingTo("10000");

        // 500 more a unit on what had already left.
        JsonNode line = margin().path("lines").get(0);
        assertThat(margin().path("cost").decimalValue()).isEqualByComparingTo("15000");
        assertThat(line.path("extraCost").decimalValue()).isEqualByComparingTo("5000");
        assertThat(line.path("extraCostLeftOut").asBoolean()).isFalse();
        assertThat(stockValue()).isEqualByComparingTo(stockValue);

        // The same request again is the same cost; other content under its id is refused.
        assertThat(send(post("/purchase-costs"), freight).path("costId").asText()).isEqualTo(recorded.path("costId").asText());
        assertThat(status(DEMO_OWNER, json(post("/purchase-costs"), cost("one", 1, "value", flourReceipt)))).isEqualTo(409);
        send(post("/purchase-costs"), cost("two", 30000, "quantity", flourReceipt, saltReceipt));
        JsonNode listed = send(get("/purchase-costs").param("purchaseOrderId", order.path("purchaseOrderId").asText()), null);
        assertThat(listed.findValuesAsText("costNumber")).containsExactly("PC-0002", "PC-0001");
        assertThat(margin().path("cost").decimalValue()).isEqualByComparingTo("17000");

        // Taken back, it costs nothing and is still listed.
        JsonNode cancelled = send(post("/purchase-costs/" + recorded.path("costId").asText() + "/cancel"), Map.of("reason", "wrong bill"));
        assertThat(cancelled.path("status").asText()).isEqualTo("cancelled");
        assertThat(margin().path("cost").decimalValue()).isEqualByComparingTo("12000");
        assertThat(send(get("/purchase-costs").param("purchaseOrderId", order.path("purchaseOrderId").asText()), null)).hasSize(2);
    }

    @Test
    void stockWithoutALotSaysTheCostIsLeftOut() throws Exception {
        start(false);
        JsonNode order = received(Map.of(flour, 100), Map.of(flour, 1000), false);
        String receipt = receipt(order, flour);
        ship(flour, inventoryOf(receipt), 10);
        assertThat(margin().path("lines").get(0).path("extraCostLeftOut").asBoolean()).isFalse();
        send(post("/purchase-costs"), cost("one", 5000, "quantity", receipt));
        JsonNode line = margin().path("lines").get(0);
        assertThat(line.path("extraCostLeftOut").asBoolean()).isTrue();
        assertThat(line.path("extraCost").decimalValue()).isEqualByComparingTo("0");
        assertThat(line.path("cost").decimalValue()).isEqualByComparingTo("10000");
    }

    @Test
    void badCostsAreRefused() throws Exception {
        start();
        String unpriced = receipt(received(Map.of(flour, 5), Map.of(), true), flour);
        for (Map<String, Object> wrong : List.of(cost("a", 0, "quantity", unpriced), cost("a", 1, "weight", unpriced), cost("a", 1, "quantity"),
            cost("a", 1, "quantity", unpriced, unpriced), cost("a", 1, "quantity", "nothing"), cost("a", 1, "value", unpriced),
            with(cost("a", 1, "quantity", unpriced), "kind", "gift"), with(cost("a", 1, "quantity", unpriced), "amount", 1.5),
            with(cost("a", 1, "quantity", unpriced), "incurredOn", "soon"), with(cost("a", 1, "quantity", unpriced), "vendorName", " "))) {
            assertThat(status(DEMO_OWNER, json(post("/purchase-costs"), wrong))).as("%s", wrong).isEqualTo(400);
        }
        // A receipt of another project is as good as none.
        String first = project;
        start();
        assertThat(status(DEMO_OWNER, json(post("/purchase-costs"), cost("a", 1, "quantity", unpriced)))).isEqualTo(400);
        String other = id();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", other, other + "@test.local", DEMO_OWNER);
        assertThat(status(other, json(post("/purchase-costs"), with(cost("a", 1, "quantity", unpriced), "projectId", first)))).isIn(403, 404);
        assertThat(jdbc.queryForObject("select count(*) from purchase_cost where project_id in (?, ?)", Integer.class, first, project)).isZero();
    }

    private void start() throws Exception {
        start(true);
    }

    private void start(boolean lots) throws Exception {
        tag = id().substring(0, 8);
        project = send(post("/projects"), Map.of("projectName", "Cost " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        today = calendar.today(project).toString();
        flour = item("flour", 1000, lots);
        salt = item("salt", 400, lots);
        bakery = send(post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag, "customer", true)).path("partnerId").asText();
    }

    private String item(String name, int unitCost, boolean lots) throws Exception {
        return send(post("/items"), Map.of("projectId", project, "itemCode", name + "-" + tag, "itemName", name, "itemType", "raw_material",
            "unitId", "unit_kg", "unitCost", unitCost, "lotManageYn", lots ? "Y" : "N")).path("itemId").asText();
    }

    /** An order received whole, each item into a LOT of its own when asked. */
    private JsonNode received(Map<String, Integer> quantities, Map<String, Integer> prices, boolean lots) throws Exception {
        List<Map<String, Object>> lines = quantities.entrySet().stream().map(one -> {
            Map<String, Object> line = new HashMap<>(Map.of("itemId", one.getKey(), "quantity", one.getValue()));
            if (prices.containsKey(one.getKey())) {
                line.put("unitPrice", prices.get(one.getKey()));
            }
            return line;
        }).toList();
        String id = send(post("/purchase-orders"), Map.of("projectId", project, "supplierName", "Mill", "lines", lines))
            .path("purchaseOrderId").asText();
        JsonNode ordered = send(post("/purchase-orders/" + id + "/order"), null);
        List<Map<String, Object>> arrived = new java.util.ArrayList<>();
        for (JsonNode line : ordered.path("lines")) {
            Map<String, Object> one = new HashMap<>(Map.of("lineId", line.path("lineId").asText(), "quantity", line.path("quantity").decimalValue(),
                "location", "WH"));
            if (lots) {
                one.put("lotNo", "Lot-" + line.path("lineNo").asInt() + "-" + tag);
            }
            arrived.add(one);
        }
        return send(post("/purchase-orders/" + id + "/receipts"), Map.of("requestId", id(), "lines", arrived));
    }

    private static String receipt(JsonNode order, String itemId) {
        for (JsonNode line : order.path("lines")) {
            for (JsonNode receipt : order.path("receipts")) {
                if (line.path("itemId").asText().equals(itemId) && receipt.path("lineId").asText().equals(line.path("lineId").asText())) {
                    return receipt.path("receiptId").asText();
                }
            }
        }
        throw new AssertionError("no receipt of " + itemId);
    }

    private String inventoryOf(String receiptId) {
        return jdbc.queryForObject("select inventory_id from purchase_receipt where receipt_id=?", String.class, receiptId);
    }

    private void ship(String itemId, String inventoryId, int quantity) throws Exception {
        JsonNode order = send(post("/sales-orders"), Map.of("projectId", project, "partnerId", bakery, "orderDate", today,
            "lines", List.of(Map.of("itemId", itemId, "quantity", quantity, "unitPrice", 3000))));
        String id = order.path("salesOrderId").asText();
        send(post("/sales-orders/" + id + "/confirm"), Map.of("expectedVersion", 0));
        send(post("/sales-shipments"), Map.of("salesOrderId", id, "shippedOn", today, "requestId", id(), "lines",
            List.of(Map.of("orderLineId", order.path("lines").get(0).path("lineId").asText(), "inventoryId", inventoryId, "quantity", quantity))));
    }

    private JsonNode margin() throws Exception {
        JsonNode found = send(get("/sales-margins").param("projectId", project), null);
        assertThat(found).hasSize(1);
        return found.get(0);
    }

    private BigDecimal stockValue() {
        return jdbc.queryForObject("select sum(n.quantity * i.unit_cost) from inventory n join item i on i.item_id=n.item_id where n.project_id=?",
            BigDecimal.class, project);
    }

    private static BigDecimal share(JsonNode cost, String receiptId) {
        for (JsonNode share : cost.path("shares")) {
            if (share.path("receiptId").asText().equals(receiptId)) {
                return share.path("amount").decimalValue();
            }
        }
        throw new AssertionError("no share of " + receiptId);
    }

    private Map<String, Object> cost(String requestId, int amount, String basis, String... receiptIds) {
        return Map.of("projectId", project, "requestId", requestId, "kind", "freight", "vendorName", "Haulier", "incurredOn", today,
            "amount", amount, "basis", basis, "receiptIds", List.of(receiptIds));
    }

    private static Map<String, Object> with(Map<String, Object> body, String key, Object value) {
        Map<String, Object> changed = new HashMap<>(body);
        changed.put(key, value);
        return changed;
    }

    private MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder request, Object body) throws Exception {
        return request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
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
