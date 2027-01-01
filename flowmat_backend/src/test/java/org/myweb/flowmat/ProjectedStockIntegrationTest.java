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
