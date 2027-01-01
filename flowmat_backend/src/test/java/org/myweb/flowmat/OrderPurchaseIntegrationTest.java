package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.stream.Stream;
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
 * Purchase orders drafted from a sales order (docs/architecture/adr/ADR-115-purchase-from-order.md): only what stock and
 * purchases do not cover, one draft a supplier, never twice, and what either document's end does to the other.
 */
@AutoConfigureMockMvc
class OrderPurchaseIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;
    private String project;
    private LocalDate today;
    private String tag;
    private String bread;
    private String jam;
    private String bakery;
    private String mill;
    private String farm;

    @Test
    void buysWhatIsShortOnceASupplier() throws Exception {
        start();
        send(post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 10, "location", "FG"));
        // The sooner order takes 8 of the 10; the later one gets 2 and is short of 18, of which 5 are on their way.
        String sooner = order(today.plusDays(3), Map.of(bread, 8));
        purchase(bread, 5);
        String later = order(today.plusDays(9), Map.of(bread, 20, jam, 4));

        assertThat(item(read(sooner), bread).path("toBuy").decimalValue()).isEqualByComparingTo("0");
        JsonNode before = read(later);
        JsonNode short1 = item(before, bread);
        assertThat(short1.path("need").decimalValue()).isEqualByComparingTo("20");
        assertThat(short1.path("fromStock").decimalValue()).isEqualByComparingTo("2");
        assertThat(short1.path("fromPurchases").decimalValue()).isEqualByComparingTo("5");
        assertThat(short1.path("toBuy").decimalValue()).isEqualByComparingTo("13");
        assertThat(short1.path("undatedPurchases").decimalValue()).isEqualByComparingTo("5");
        assertThat(short1.path("supplierName").asText()).isEqualTo("Mill " + tag);
        assertThat(item(before, jam).path("supplierId").isNull()).isTrue();

        Map<String, Object> request = Map.of("requestId", "one", "seen", 0,
            "lines", List.of(line(bread, mill, 15), line(jam, farm, 4)));
        JsonNode bought = send(buy(later), request);
        assertThat(bought.path("purchases").findValuesAsText("status")).containsExactly("draft", "draft");
        assertThat(item(bought, bread).path("toBuy").decimalValue()).isEqualByComparingTo("0");
        assertThat(bought.path("bought").asInt()).isEqualTo(2);
        JsonNode draft = send(get("/purchase-orders/" + purchaseOf(bought, bread).path("purchaseOrderId").asText()), null);
        assertThat(draft.path("supplierName").asText()).isEqualTo("Mill " + tag);
        assertThat(draft.path("note").asText()).isEqualTo("For SO-0002, due " + today.plusDays(9));
        assertThat(draft.path("lines").get(0).path("quantity").decimalValue()).isEqualByComparingTo("15");
        assertThat(draft.path("lines").get(0).path("unitPrice").decimalValue()).isEqualByComparingTo("500");

        // The same request again buys nothing more; other lines under its id, and a decision on the old answer, are refused.
        assertThat(send(buy(later), request).path("bought").asInt()).isEqualTo(2);
        assertThat(status(DEMO_OWNER, json(buy(later), Map.of("requestId", "one", "seen", 2, "lines", List.of(line(bread, mill, 1))))))
            .isEqualTo(409);
        assertThat(status(DEMO_OWNER, json(buy(later), Map.of("requestId", "two", "seen", 0, "lines", List.of(line(bread, mill, 1))))))
            .isEqualTo(409);
        assertThat(purchaseOrders()).isEqualTo(3);
    }

    @Test
    void whatWasBoughtForAnOrderCoversItFirst() throws Exception {
        start();
        String sooner = order(today.plusDays(3), Map.of(bread, 10));
        String later = order(today.plusDays(9), Map.of(bread, 10));
        send(buy(later), Map.of("requestId", "one", "seen", 0, "lines", List.of(line(bread, mill, 12))));
        assertThat(item(read(later), bread).path("toBuy").decimalValue()).isEqualByComparingTo("0");
        assertThat(item(read(later), bread).path("fromPurchases").decimalValue()).isEqualByComparingTo("10");
        // Only the 2 the later order does not need are there for the sooner one.
        assertThat(item(read(sooner), bread).path("fromPurchases").decimalValue()).isEqualByComparingTo("2");
        assertThat(item(read(sooner), bread).path("toBuy").decimalValue()).isEqualByComparingTo("8");

        // A purchase made for no order goes to the one due first.
        purchase(bread, 3);
        assertThat(item(read(sooner), bread).path("toBuy").decimalValue()).isEqualByComparingTo("5");
        assertThat(item(read(later), bread).path("toBuy").decimalValue()).isEqualByComparingTo("0");
    }

    @Test
    void twoPeopleAtOnceBuyOnce() throws Exception {
        start();
        String order = order(null, Map.of(bread, 6));
        List<Integer> answers = Stream.of("a", "b", "c", "c").map(requestId -> CompletableFuture.supplyAsync(() -> {
            try {
                return status(DEMO_OWNER, json(buy(order), Map.of("requestId", requestId, "seen", 0, "lines", List.of(line(bread, mill, 6)))));
            } catch (Exception failure) {
                throw new IllegalStateException(failure);
            }
        })).toList().stream().map(CompletableFuture::join).toList();
        assertThat(answers).containsOnly(200, 409);
        assertThat(purchaseOrders()).isEqualTo(1);
        assertThat(read(order).path("bought").asInt()).isEqualTo(1);
    }

    @Test
    void eitherDocumentEndsOnItsOwn() throws Exception {
        start();
        String order = order(null, Map.of(bread, 6));
        JsonNode bought = send(buy(order), Map.of("requestId", "one", "seen", 0, "lines", List.of(line(bread, mill, 6))));
        String first = purchaseOf(bought, bread).path("purchaseOrderId").asText();

        // Cancelled with the supplier: it is shown as it ended and the order is short again.
        send(post("/purchase-orders/" + first + "/cancel"), Map.of("reason", "sold out"));
        JsonNode again = read(order);
        assertThat(purchaseOf(again, bread).path("status").asText()).isEqualTo("cancelled");
        assertThat(item(again, bread).path("toBuy").decimalValue()).isEqualByComparingTo("6");

        send(buy(order), Map.of("requestId", "two", "seen", 1, "lines", List.of(line(bread, mill, 6))));
        String second = read(order).path("purchases").get(1).path("purchaseOrderId").asText();
        String lineId = send(post("/purchase-orders/" + second + "/order"), null).path("lines").get(0).path("lineId").asText();
        send(post("/purchase-orders/" + second + "/receipts"), Map.of("requestId", id(), "lines",
            List.of(Map.of("lineId", lineId, "quantity", 2, "location", "FG"))));
        JsonNode partly = read(order);
        assertThat(partly.path("purchases").get(1).path("receivedQuantity").decimalValue()).isEqualByComparingTo("2");
        assertThat(item(partly, bread).path("fromStock").decimalValue()).isEqualByComparingTo("2");
        assertThat(item(partly, bread).path("fromPurchases").decimalValue()).isEqualByComparingTo("4");

        // The sales order is cancelled: its purchase stays ordered and is still shown, and nothing more is bought.
        int version = send(get("/sales-orders/" + order), null).path("version").asInt();
        send(post("/sales-orders/" + order + "/cancel"), Map.of("expectedVersion", version, "reason", "called off"));
        JsonNode cancelled = read(order);
        assertThat(cancelled.path("items")).isEmpty();
        assertThat(cancelled.path("purchases").findValuesAsText("status")).containsExactly("cancelled", "ordered");
        assertThat(status(DEMO_OWNER, json(buy(order), Map.of("requestId", "three", "seen", 2, "lines", List.of(line(bread, mill, 1))))))
            .isEqualTo(409);
    }

    @Test
    void badRequestsBuyNothing() throws Exception {
        start();
        String order = order(null, Map.of(bread, 6));
        for (List<Map<String, Object>> lines : List.of(List.<Map<String, Object>>of(), List.of(line(jam, farm, 1)), List.of(line(bread, mill, 0)),
            List.of(line(bread, "", 1)), List.of(line(bread, bakery, 1)), List.of(line(bread, mill, 1), line(bread, farm, 1)))) {
            assertThat(status(DEMO_OWNER, json(buy(order), Map.of("requestId", id(), "seen", 0, "lines", lines)))).as("%s", lines).isIn(400, 409);
        }
        assertThat(status(DEMO_OWNER, json(buy(order), Map.of("seen", 0, "lines", List.of(line(bread, mill, 1)))))).isEqualTo(400);
        assertThat(status(DEMO_OWNER, json(buy(order), Map.of("requestId", "x", "lines", List.of(line(bread, mill, 1)))))).isEqualTo(400);
        String other = id();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", other, other + "@test.local", DEMO_OWNER);
        assertThat(status(other, get("/sales-orders/" + order + "/purchases"))).isIn(403, 404);
        assertThat(status(other, json(buy(order), Map.of("requestId", "x", "seen", 0, "lines", List.of(line(bread, mill, 1))))))
            .isIn(403, 404);
        assertThat(purchaseOrders()).isZero();
    }

    private void start() throws Exception {
        tag = id().substring(0, 8);
        project = send(post("/projects"), Map.of("projectName", "Bought " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        today = calendar.today(project);
        bread = item("bread");
        jam = item("jam");
        bakery = partner("Bakery", true);
        mill = partner("Mill", false);
        farm = partner("Farm", false);
        send(put("/supplier-items"), Map.of("projectId", project, "itemId", bread, "supplierId", mill, "unitPrice", 500));
    }

    private String item(String name) throws Exception {
        return send(post("/items"), Map.of("projectId", project, "itemCode", name + "-" + tag, "itemName", name, "itemType", "raw_material",
            "unitId", "unit_kg")).path("itemId").asText();
    }

    private String partner(String name, boolean customer) throws Exception {
        return send(post("/partners"), Map.of("projectId", project, "partnerName", name + " " + tag, "customer", customer, "supplier", !customer))
            .path("partnerId").asText();
    }

    private String order(LocalDate due, Map<String, Integer> quantities) throws Exception {
        var body = new java.util.HashMap<String, Object>(Map.of("projectId", project, "partnerId", bakery, "orderDate", today.toString(),
            "lines", quantities.entrySet().stream().map(one -> Map.of("itemId", one.getKey(), "quantity", one.getValue(), "unitPrice", 1000)).toList()));
        if (due != null) {
            body.put("dueDate", due.toString());
        }
        String id = send(post("/sales-orders"), body).path("salesOrderId").asText();
        send(post("/sales-orders/" + id + "/confirm"), Map.of("expectedVersion", 0));
        return id;
    }

    private void purchase(String itemId, int quantity) throws Exception {
        send(post("/purchase-orders/" + send(post("/purchase-orders"), Map.of("projectId", project, "supplierId", mill,
            "lines", List.of(Map.of("itemId", itemId, "quantity", quantity)))).path("purchaseOrderId").asText() + "/order"), null);
    }

    private static Map<String, Object> line(String itemId, String supplierId, int quantity) {
        return Map.of("itemId", itemId, "supplierId", supplierId, "quantity", quantity);
    }

    private static MockHttpServletRequestBuilder buy(String order) {
        return post("/sales-orders/" + order + "/purchases");
    }

    private JsonNode read(String order) throws Exception {
        return send(get("/sales-orders/" + order + "/purchases"), null);
    }

    private static JsonNode item(JsonNode answer, String itemId) {
        return with(answer.path("items"), itemId);
    }

    private static JsonNode purchaseOf(JsonNode answer, String itemId) {
        return with(answer.path("purchases"), itemId);
    }

    private static JsonNode with(JsonNode rows, String itemId) {
        for (JsonNode row : rows) {
            if (row.path("itemId").asText().equals(itemId)) {
                return row;
            }
        }
        throw new AssertionError("no row of " + itemId + " in " + rows);
    }

    private int purchaseOrders() {
        return jdbc.queryForObject("select count(*) from purchase_order where project_id=?", Integer.class, project);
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
