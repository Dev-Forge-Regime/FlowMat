package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Many prices changed at once (docs/architecture/adr/ADR-128-price-changes.md): never raised twice, whether an answer was lost or two
 * people did it together, from today or a later day, and quotes already written keep their prices.
 */
@AutoConfigureMockMvc
class PriceChangeIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;
    @Autowired private PlatformTransactionManager transactions;

    private final String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
    private String project;
    private String bakery;
    private LocalDate today;
    private final List<String> items = new ArrayList<>();
    private final List<String> priced = new ArrayList<>();

    @BeforeEach
    void threePrices() throws Exception {
        project = ok(post("/projects"), Map.of("projectName", "Raise " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        today = calendar.today(project);
        bakery = ok(post("/partners"), Map.of("projectId", project, "partnerName", "Bakery", "customer", true)).path("partnerId").asText();
        for (int at = 0; at < 3; at++) {
            items.add(ok(post("/items"), Map.of("projectId", project, "itemCode", "PC-" + at, "itemName", "Item " + at, "itemType", "finished_good",
                "unitId", "unit_kg")).path("itemId").asText());
            priced.add(ok(post("/sales-prices"), Map.of("projectId", project, "partnerId", bakery, "itemId", items.get(at), "unitPrice",
                1000 * (at + 1), "note", "n" + at)).path("priceId").asText());
        }
    }

    @Test
    void fromTodayThePricesChangeOnceAndWrittenQuotesStay() throws Exception {
        String quote = quote(items.get(0), today, 1000);
        JsonNode look = look("5", null, priced);
        assertThat(look.path("changed").asInt()).isEqualTo(3);
        assertThat(look.path("rows").get(0).path("changes").get(0).path("next").asText()).isEqualTo("1050");
        assertThat(price(0)).isEqualTo("1000");

        List<Map<String, Object>> rows = rows(look, priced);
        // One typed by hand, one typed to what it is now.
        rows.get(1).put("unitPrice", "2,222");
        rows.get(2).put("unitPrice", "3000");
        JsonNode saved = save(rows, null);
        assertThat(outcomes(saved)).containsExactly("changed", "changed", "same");
        assertThat(List.of(price(0), price(1), price(2))).containsExactly("1050", "2222", "3000");
        // The answer was lost: sent again, nothing goes up twice, and the note is as it was.
        assertThat(outcomes(save(rows, null))).containsOnly("same");
        assertThat(price(0)).isEqualTo("1050");
        assertThat(jdbc.queryForObject("select note from sales_price where price_id = ?", String.class, priced.get(0))).isEqualTo("n0");
        assertThat(ok(get("/sales-orders/" + quote), null).path("lines").get(0).path("unitPrice").decimalValue()).isEqualByComparingTo("1000");

        // What somebody changed after the look is told and not written over; a wrong price is too.
        List<Map<String, Object>> stale = rows(look("10", null, priced), priced);
        ok(put("/sales-prices/" + priced.get(0)), Map.of("unitPrice", 900, "expectedVersion", 1));
        stale.get(1).put("unitPrice", "-1");
        stale.add(Map.of("priceId", "gone", "version", 0, "now", "1", "unitPrice", "2"));
        JsonNode refused = save(stale, null);
        assertThat(outcomes(refused)).containsExactly("refused", "refused", "changed", "refused");
        assertThat(refused.path("rows").get(0).path("message").asText()).contains("changed after");
        assertThat(price(0)).isEqualTo("900");
    }

    @Test
    void fromALaterDayTodaysPriceStaysAndTheNextChangeGoesOnFromIt() throws Exception {
        LocalDate day = today.plusDays(30);
        List<Map<String, Object>> rows = rows(look("10", day, priced), priced);
        assertThat(outcomes(save(rows, day))).containsOnly("changed");
        assertThat(outcomes(save(rows, day))).containsOnly("same");
        assertThat(price(0)).isEqualTo("1000");
        assertThat(listed(items.get(0), today)).isEqualTo("1000");
        assertThat(listed(items.get(0), day.minusDays(1))).isEqualTo("1000");
        assertThat(listed(items.get(0), day)).isEqualTo("1100");
        // While one is waiting, another is not put on top of it, from today or later.
        for (LocalDate from : new LocalDate[] {null, day, day.plusDays(1)}) {
            JsonNode again = look("10", from, priced);
            assertThat(outcomes(again)).containsOnly("refused");
            assertThat(again.path("rows").get(0).path("message").asText()).startsWith("A price from " + day);
        }

        // Once its day has come it is the price the next change goes on from.
        jdbc.update("update sales_price_tier set valid_from = ? where project_id = ?", today.minusDays(1), project);
        JsonNode now = look("10", null, priced.subList(0, 1));
        assertThat(now.path("rows").get(0).path("changes").get(0).path("now").asText()).isEqualTo("1100");
        assertThat(outcomes(save(rows(now, priced), null))).containsExactly("changed");
        assertThat(listed(items.get(0), today)).isEqualTo("1210");
        LocalDate next = today.plusDays(5);
        List<Map<String, Object>> later = rows(look("10", next, priced.subList(0, 1)), priced);
        assertThat(outcomes(save(later, next))).containsExactly("changed");
        assertThat(outcomes(save(later, next))).containsExactly("same");
        assertThat(listed(items.get(0), next.minusDays(1))).isEqualTo("1210");
        assertThat(listed(items.get(0), next)).isEqualTo("1331");
    }

    @Test
    void pricesByQuantityOrPeriodAreLeftToAPersonAndEndedOnesDoNotCount() throws Exception {
        tier(items.get(0), 10, today, null);
        tier(items.get(1), 0, today, today.plusDays(3));
        tier(items.get(2), 0, today.minusDays(9), today.minusDays(1));
        JsonNode look = look("10", null, priced);
        assertThat(outcomes(look)).containsExactly("refused", "refused", "changed");
        assertThat(look.path("rows").get(0).path("message").asText()).contains("by quantity or period");
    }

    @Test
    void twoPeopleAtOnceRaiseThePricesOnce() throws Exception {
        for (LocalDate from : new LocalDate[] {null, today.plusDays(7)}) {
            List<String> before = List.of(price(0), price(1), price(2));
            // The same percent and another one, both looked at before either is saved.
            List<List<Map<String, Object>>> both = List.of(rows(look("10", from, priced), priced), rows(look("20", from, priced), priced));
            List<CompletableFuture<JsonNode>> sent = new ArrayList<>();
            // The prices' rows are held from a third connection until both wait, so neither simply runs after the other.
            new TransactionTemplate(transactions).executeWithoutResult(status -> {
                jdbc.queryForList("select price_id from sales_price where project_id = ? for update", project);
                for (List<Map<String, Object>> rows : both) {
                    sent.add(CompletableFuture.supplyAsync(() -> {
                        try {
                            return save(rows, from);
                        } catch (Exception failure) {
                            throw new IllegalStateException(failure);
                        }
                    }));
                }
                untilTwoWait();
            });
            JsonNode one = sent.get(0).get(60, TimeUnit.SECONDS);
            JsonNode other = sent.get(1).get(60, TimeUnit.SECONDS);
            for (int at = 0; at < 3; at++) {
                assertThat(List.of(outcomes(one).get(at), outcomes(other).get(at))).containsExactlyInAnyOrder("changed", "refused");
                int was = Integer.parseInt(before.get(at));
                String now = from == null ? price(at) : listed(items.get(at), from);
                assertThat(now).isIn(String.valueOf(was * 11 / 10), String.valueOf(was * 12 / 10));
            }
        }
    }

    @Test
    void wrongRequestsAreRefusedWhole() throws Exception {
        send(DEMO_OWNER, post("/sales-prices/change"), body(true, today.minusDays(1), rule("5"), List.of(Map.of("priceId", priced.get(0)))), 400);
        send(DEMO_OWNER, post("/sales-prices/change"), body(true, null, null, List.of(Map.of("priceId", priced.get(0)))), 400);
        send(DEMO_OWNER, post("/sales-prices/change"), body(true, null, rule("5"), List.of()), 400);
        send("unrelated-user", post("/sales-prices/change"), body(true, null, rule("5"), List.of(Map.of("priceId", priced.get(0)))), 403);
    }

    private void untilTwoWait() {
        long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(20);
        while (System.nanoTime() < end) {
            Integer waiting = jdbc.queryForObject("select count(distinct pid) from pg_locks where not granted", Integer.class);
            if (waiting != null && waiting >= 2) return;
            try {
                Thread.sleep(50);
            } catch (InterruptedException stopped) {
                Thread.currentThread().interrupt();
                return;
            }
        }
        throw new AssertionError("The two changes did not come to wait.");
    }

    private void tier(String item, int minimum, LocalDate from, LocalDate to) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("projectId", project, "partnerId", bakery, "itemId", item, "minQuantity", minimum,
            "validFrom", from.toString(), "unitPrice", 5));
        body.put("validTo", to == null ? null : to.toString());
        ok(post("/sales-prices/tiers"), body);
    }

    private static Map<String, Object> rule(String percent) {
        return Map.of("by", "percent", "value", percent, "unit", "1", "round", "nearest");
    }

    private Map<String, Object> body(boolean dryRun, LocalDate from, Map<String, Object> rule, List<? extends Map<String, ?>> rows) {
        Map<String, Object> body = new HashMap<>(Map.of("projectId", project, "dryRun", dryRun, "rows", rows));
        body.put("from", from == null ? null : from.toString());
        body.put("rule", rule);
        return body;
    }

    private JsonNode look(String percent, LocalDate from, List<String> priceIds) throws Exception {
        return ok(post("/sales-prices/change"), body(true, from, rule(percent), priceIds.stream().map(id -> Map.of("priceId", id)).toList()));
    }

    /** The rows a screen sends back: each price's version, what it was and what it becomes, and no percent. */
    private static List<Map<String, Object>> rows(JsonNode look, List<String> priceIds) {
        List<Map<String, Object>> rows = new ArrayList<>();
        for (JsonNode row : look.path("rows")) {
            JsonNode change = row.path("changes").get(0);
            rows.add(new HashMap<>(Map.of("priceId", priceIds.get(row.path("line").asInt() - 1), "version", row.path("version").asLong(),
                "now", change.path("now").asText(), "unitPrice", change.path("next").asText())));
        }
        return rows;
    }

    private JsonNode save(List<Map<String, Object>> rows, LocalDate from) throws Exception {
        return ok(post("/sales-prices/change"), body(false, from, null, rows));
    }

    private static List<String> outcomes(JsonNode told) {
        return told.path("rows").findValuesAsText("outcome");
    }

    private String price(int at) {
        return jdbc.queryForObject("select unit_price from sales_price where price_id = ?", java.math.BigDecimal.class, priced.get(at))
            .stripTrailingZeros().toPlainString();
    }

    /** What a new quote of that day takes from the list. */
    private String listed(String item, LocalDate on) throws Exception {
        Map<String, Object> line = Map.of("itemId", item, "quantity", 1);
        return ok(post("/sales-orders"), Map.of("projectId", project, "partnerId", bakery, "orderDate", on.toString(), "lines", List.of(line)))
            .path("lines").get(0).path("unitPrice").decimalValue().stripTrailingZeros().toPlainString();
    }

    private String quote(String item, LocalDate on, int unitPrice) throws Exception {
        return ok(post("/sales-orders"), Map.of("projectId", project, "partnerId", bakery, "orderDate", on.toString(), "lines",
            List.of(Map.of("itemId", item, "quantity", 1, "unitPrice", unitPrice)))).path("salesOrderId").asText();
    }

    private JsonNode ok(MockHttpServletRequestBuilder request, Object body) throws Exception {
        return send(DEMO_OWNER, request, body, 200);
    }

    private JsonNode send(String user, MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(user));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        JsonNode parsed = mapper.readTree(response.getContentAsString(java.nio.charset.StandardCharsets.UTF_8));
        assertThat(response.getStatus()).as(parsed.path("message").asText()).isEqualTo(expected);
        return parsed.path("data");
    }
}
