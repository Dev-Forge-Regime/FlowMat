package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Arrays;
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
 * Due dates of order lines (docs/architecture/adr/ADR-120-order-line-due-dates.md): a line without one follows the order's, what
 * reads dates reads the line's, and a date moved after confirming keeps who, when, from, to and why.
 */
@AutoConfigureMockMvc
class SalesOrderDueDateIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;
    private String project;
    private LocalDate today;
    private String bread;
    private String cake;
    private String bakery;

    @Test
    void whatReadsTheDateReadsTheLines() throws Exception {
        start();
        // The order is due in 20 days; its bread today, its cake with the order.
        JsonNode order = confirmed(today.plusDays(20), line(bread, 2, 1000, today), line(cake, 1, 5000, null));
        assertThat(order.path("lines").get(0).path("dueDate").asText()).isEqualTo(today.toString());
        assertThat(order.path("lines").get(1).path("dueDate").isNull()).isTrue();

        // Today's work: only what is due, at its value.
        JsonNode toShip = ok(get("/today-work").param("projectId", project), null).path("toShip");
        assertThat(toShip.path("count").asInt()).isEqualTo(1);
        assertThat(toShip.path("amount").decimalValue()).isEqualByComparingTo("2000");
        assertThat(toShip.path("rows").get(0).path("date").asText()).isEqualTo(today.toString());
        // The cash forecast: each line's money in its own week, and no won twice.
        JsonNode weeks = ok(get("/cash-forecast").param("projectId", project), null).path("weeks");
        assertThat(estimated(weeks, 0)).isEqualByComparingTo("2200");
        assertThat(estimated(weeks, 2)).isEqualByComparingTo("5500");
        // What to plan, in the order lines are due, and the day stock leaves.
        JsonNode plan = ok(get("/sales-order-plan-suggestions").param("projectId", project), null);
        assertThat(plan.findValuesAsText("dueDate")).containsExactly(today.toString(), today.plusDays(20).toString());
        assertThat(leaves(bread)).isEqualTo(today.toString());
        assertThat(leaves(cake)).isEqualTo(today.plusDays(20).toString());

        // The order's date moves the line that follows it and not the other.
        move(order, today.plusDays(3), List.of(), "truck", 200);
        assertThat(leaves(bread)).isEqualTo(today.toString());
        assertThat(leaves(cake)).isEqualTo(today.plusDays(3).toString());
    }

    @Test
    void movingADateAfterConfirmingIsKept() throws Exception {
        start();
        LocalDate first = today.plusDays(5);
        JsonNode order = confirmed(first, line(bread, 2, 1000, null), line(cake, 1, 5000, today.plusDays(9)));
        String breadLine = order.path("lines").get(0).path("lineId").asText();
        String cakeLine = order.path("lines").get(1).path("lineId").asText();

        move(order, first, List.of(date(breadLine, today.plusDays(7))), " ", 400);
        move(order, today.minusDays(40), List.of(), "before the order", 400);
        move(order, first, List.of(date(breadLine, today.minusDays(40))), "before the order", 400);
        move(order, first, List.of(date("nothing", today)), "not its line", 400);
        move(order, first, List.of(date(breadLine, today), date(breadLine, today)), "twice", 400);
        JsonNode moved = move(order, today.plusDays(6), List.of(date(breadLine, today.plusDays(7)), date(cakeLine, null)), "customer asked", 200);
        assertThat(moved.path("version").asLong()).isEqualTo(order.path("version").asLong() + 1);
        assertThat(moved.path("dueDate").asText()).isEqualTo(today.plusDays(6).toString());
        JsonNode changes = moved.path("dateChanges");
        assertThat(changes).hasSize(3);
        assertThat(changes.get(0).path("lineNo").isNull()).isTrue();
        assertThat(changes.get(0).path("previousDate").asText()).isEqualTo(first.toString());
        assertThat(changes.get(0).path("dueDate").asText()).isEqualTo(today.plusDays(6).toString());
        assertThat(changes.get(1).path("lineNo").asInt()).isEqualTo(1);
        assertThat(changes.get(1).path("previousDate").isNull()).isTrue();
        assertThat(changes.get(2).path("dueDate").isNull()).isTrue();
        assertThat(changes.findValuesAsText("reason")).containsOnly("customer asked");
        assertThat(changes.findValuesAsText("changedBy")).containsOnly(DEMO_OWNER);

        // A repeat after a lost answer adds nothing; another move from the old version is refused.
        assertThat(move(order, today.plusDays(6), List.of(date(breadLine, today.plusDays(7)), date(cakeLine, null)), "customer asked", 200)
            .path("dateChanges")).hasSize(3);
        move(order, today.plusDays(8), List.of(), "again", 409);

        // A line shipped in full keeps its date; a closed order's dates stay.
        String stock = ok(post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 5, "location", "FG"))
            .path("inventoryId").asText();
        ok(post("/sales-shipments"), Map.of("salesOrderId", id(order), "shippedOn", today.toString(), "requestId", uuid(),
            "lines", List.of(Map.of("orderLineId", breadLine, "inventoryId", stock, "quantity", 2))));
        move(moved, today.plusDays(6), List.of(date(breadLine, today.plusDays(8))), "late", 409);
        ok(post("/sales-orders/" + id(order) + "/close"), Map.of("expectedVersion", moved.path("version").asLong(), "reason", "enough"));
        move(moved, today.plusDays(8), List.of(), "closed", 409);
    }

    @Test
    void aQuoteCarriesLineDatesAndOnlyWritersMoveThem() throws Exception {
        start();
        Map<String, Object> quote = sale(today, line(bread, 1, 1000, today.minusDays(40)));
        call(DEMO_OWNER, post("/sales-orders"), quote, 400);
        JsonNode draft = ok(post("/sales-orders"), sale(null, line(bread, 1, 1000, today.plusDays(2))));
        move(draft, today.plusDays(3), List.of(), "still a quote", 409);
        Map<String, Object> change = sale(null, line(bread, 1, 1000, null));
        change.put("expectedVersion", 0);
        assertThat(ok(put("/sales-orders/" + id(draft)), change).path("lines").get(0).path("dueDate").isNull()).isTrue();

        JsonNode order = confirmed(today, line(bread, 1, 1000, null));
        String viewer = uuid();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", viewer, viewer + "@test.local", DEMO_OWNER);
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role) values(?,?,?,?)", uuid(), project, viewer,
            "viewer");
        call(viewer, post("/sales-orders/" + id(order) + "/due-dates"), dates(order, today.plusDays(1), List.of(), "no"), 403);
    }

    private void start() throws Exception {
        String tag = uuid().substring(0, 8);
        project = ok(post("/projects"), Map.of("projectName", "Due dates " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        today = calendar.today(project);
        bread = item("DB-" + tag);
        cake = item("DC-" + tag);
        bakery = ok(post("/partners"), Map.of("projectId", project, "partnerName", "Bakery", "customer", true)).path("partnerId").asText();
    }

    private String item(String code) throws Exception {
        return ok(post("/items"), Map.of("projectId", project, "itemCode", code, "itemName", code, "itemType", "finished_good",
            "unitId", "unit_ea", "lotManageYn", "N")).path("itemId").asText();
    }

    private static Map<String, Object> line(String item, int quantity, int price, LocalDate due) {
        Map<String, Object> line = new HashMap<>(Map.of("itemId", item, "quantity", quantity, "unitPrice", price));
        line.put("dueDate", due == null ? null : due.toString());
        return line;
    }

    @SafeVarargs
    private Map<String, Object> sale(LocalDate due, Map<String, Object>... lines) {
        Map<String, Object> body = new HashMap<>(Map.of("projectId", project, "partnerId", bakery, "orderDate", today.minusDays(30).toString(),
            "lines", Arrays.asList(lines)));
        body.put("dueDate", due == null ? null : due.toString());
        return body;
    }

    @SafeVarargs
    private JsonNode confirmed(LocalDate due, Map<String, Object>... lines) throws Exception {
        return ok(post("/sales-orders/" + id(ok(post("/sales-orders"), sale(due, lines))) + "/confirm"), Map.of("expectedVersion", 0));
    }

    private static Map<String, Object> date(String lineId, LocalDate due) {
        Map<String, Object> line = new HashMap<>(Map.of("lineId", lineId));
        line.put("dueDate", due == null ? null : due.toString());
        return line;
    }

    private static Map<String, Object> dates(JsonNode order, LocalDate due, List<Map<String, Object>> lines, String reason) {
        return Map.of("expectedVersion", order.path("version").asLong(), "dueDate", due.toString(), "lines", lines, "reason", reason);
    }

    private JsonNode move(JsonNode order, LocalDate due, List<Map<String, Object>> lines, String reason, int expected) throws Exception {
        return call(DEMO_OWNER, post("/sales-orders/" + id(order) + "/due-dates"), dates(order, due, lines, reason), expected);
    }

    private String leaves(String item) throws Exception {
        return ok(get("/projected-stock").param("projectId", project).param("itemId", item), null).path("moves").get(0).path("date").asText();
    }

    private static BigDecimal estimated(JsonNode weeks, int at) {
        return weeks.get(at).path("flow").path("estimatedIn").decimalValue();
    }

    private static String id(JsonNode order) {
        return order.path("salesOrderId").asText();
    }

    private static String uuid() {
        return UUID.randomUUID().toString();
    }

    private JsonNode ok(MockHttpServletRequestBuilder request, Object body) throws Exception {
        return call(DEMO_OWNER, request, body, 200);
    }

    private JsonNode call(String user, MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(user));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return mapper.readTree(response.getContentAsString()).path("data");
    }
}
