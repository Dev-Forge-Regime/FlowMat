package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Predicate;
import java.util.stream.Collectors;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** Stock records and LOTs a page at a time, and the sums over all stock (ADR-103), against what the whole lists say, in a project of its own. */
@AutoConfigureMockMvc
class StockSearchIntegrationTest extends IntegrationTestSupport {

    private static final int ROWS = 230;

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;

    private String project;

    /**
     * A project on UTC with items 0 to 4, item 3 without a cost and item 4 at a cost of 0. Stock records 1 to 230, ten to an instant, over the
     * items in turn: every 6th empty, every 4th with a minimum it is under or just at, every 3rd reserved in part. LOTs 1 to 230, one per
     * record, in all six states, expiring from 5 days ago to 40 days ahead, every 5th never. A deleted record of LOT 1.
     */
    @BeforeEach
    void stock() {
        project = "prj-" + UUID.randomUUID().toString().substring(0, 12);
        jdbc.update("insert into project(project_id, project_name, owner_id, time_zone) values (?, ?, ?, 'UTC')", project, project, DEMO_OWNER);
        run("""
            insert into item(item_id, project_id, item_code, item_name, unit_id, unit_cost, lot_manage_yn)
            select '{p}-i' || g, '{p}', 'CODE_' || g, 'Flour ' || g || '%', 'unit_kg', case when g = 3 then null when g = 4 then 0 else 1.2345 * (g + 1) end, 'Y'
            from generate_series(0, 4) g
            """);
        run("""
            insert into lot_master(lot_id, project_id, item_id, lot_no, lot_status, expiry_date, created_at)
            select '{p}-l' || g, '{p}', '{p}-i' || g % 5, 'LOT-' || lpad(g::text, 4, '0'),
                (array['available', 'reserved', 'quarantined', 'inspection_pending', 'consumed', 'closed'])[1 + g % 6],
                case when g % 5 <> 0 then (now() at time zone 'UTC')::date - 5 + g % 46 end, {at}
            from generate_series(1, 230) g
            """);
        run("""
            insert into inventory(inventory_id, project_id, item_id, lot_id, quantity, reserved_quantity, available_quantity, location, min_threshold,
                created_at, deleted_yn)
            select '{p}-s' || g, '{p}', '{p}-i' || g % 5, '{p}-l' || least(g, 230), q, r, q - r, case when g % 10 = 0 then 'Cold_' || g else 'A-' || g end,
                case when g % 4 = 0 then case when g % 8 = 0 then q - r else q - r + 0.0001 end when g % 7 = 0 then 0 end, {at},
                case when g > 230 then 'Y' else 'N' end
            from generate_series(1, 231) g, lateral (select case when g % 6 = 0 then 0 else 10.5 + g end q) a,
                lateral (select case when g % 3 = 0 and q > 0 then 2.25 else 0 end r) b
            """);
    }

    @Test
    void pagesGiveEveryRowOnceInTheOrderOfTheWholeList() throws Exception {
        for (Map.Entry<String, String> list : Map.of("/inventories", "inventory", "/lots", "lot_master").entrySet()) {
            String id = list.getKey().equals("/lots") ? "lot_id" : "inventory_id";
            List<JsonNode> pages = walk(list.getKey(), "limit", "7");
            assertThat(pages).as(list.getKey()).hasSize(ROWS).containsExactlyInAnyOrderElementsOf(rows(list.getKey()));
            // Rows of one instant go by the id; the whole list leaves them in any order.
            String way = id.equals("lot_id") ? " desc" : " asc";
            Map<String, Timestamp> madeAt = jdbc.query("select " + id + ", created_at from " + list.getValue() + " where project_id = ?",
                found -> {
                    Map<String, Timestamp> all = new HashMap<>();
                    while (found.next()) {
                        all.put(found.getString(1), found.getTimestamp(2));
                    }
                    return all;
                }, project);
            assertThat(rows(list.getKey())).extracting(one -> madeAt.get(one.path(id.equals("lot_id") ? "lotId" : "inventoryId").asText()))
                .isSortedAccordingTo(id.equals("lot_id") ? Comparator.reverseOrder() : Comparator.naturalOrder());
            assertThat(pages).extracting(one -> one.path(id.equals("lot_id") ? "lotId" : "inventoryId").asText()).isEqualTo(jdbc.queryForList(
                "select " + id + " from " + list.getValue() + " where project_id = ? and " + id + " <> ? order by created_at" + way + ", " + id + way,
                String.class, project, project + "-s231"));
            assertThat(data(list.getKey() + "/search").path("items")).hasSize(100);
        }
    }

    @Test
    void theDatabaseFiltersAndSearchesStock() throws Exception {
        List<JsonNode> whole = rows("/inventories");
        String item = project + "-i2";
        List<JsonNode> ofItem = whole.stream().filter(one -> one.path("itemId").asText().equals(item)).toList();
        assertThat(rows("/inventories", "itemId", item)).hasSize(46).containsExactlyElementsOf(ofItem);
        assertThat(walk("/inventories", "itemId", item, "limit", "9")).containsExactlyInAnyOrderElementsOf(ofItem);
        assertThat(walk("/inventories", "low", "true", "limit", "9")).hasSizeBetween(20, 60)
            .containsExactlyInAnyOrderElementsOf(whole.stream().filter(one -> one.path("stockLevel").asText().equals("low")).toList());
        assertThat(walk("/inventories", "q", "cold_")).hasSize(23);
        assertThat(walk("/inventories", "q", "lot-0007")).extracting(one -> one.path("inventoryId").asText()).containsExactly(project + "-s7");
        assertThat(walk("/inventories", "q", "code_2")).hasSize(46);
        assertThat(walk("/inventories", "q", "flour 2%", "low", "true")).allSatisfy(one -> assertThat(one.path("itemId").asText()).isEqualTo(item));
        assertThat(walk("/inventories", "q", "cold%")).isEmpty();
    }

    @Test
    void theDatabaseFiltersAndSearchesLots() throws Exception {
        List<JsonNode> whole = rows("/lots");
        LocalDate today = LocalDate.now(ZoneOffset.UTC);
        Map<String, Predicate<JsonNode>> expiries = Map.of(
            "expired", one -> !one.path("expiryDate").isNull() && LocalDate.parse(one.path("expiryDate").asText()).isBefore(today),
            "soon", one -> !one.path("expiryDate").isNull() && !LocalDate.parse(one.path("expiryDate").asText()).isBefore(today)
                && !LocalDate.parse(one.path("expiryDate").asText()).isAfter(today.plusDays(30)),
            "none", one -> one.path("expiryDate").isNull());
        for (var expiry : expiries.entrySet()) {
            assertThat(walk("/lots", "expiry", expiry.getKey(), "limit", "9")).as(expiry.getKey()).hasSizeGreaterThan(15)
                .containsExactlyInAnyOrderElementsOf(whole.stream().filter(expiry.getValue()).toList());
        }
        assertThat(walk("/lots", "expiry", "expired")).allMatch(one -> one.path("expired").asBoolean());
        assertThat(walk("/lots", "expiry", "soon")).extracting(one -> one.path("expiryDate").asText())
            .contains(today.toString(), today.plusDays(30).toString());
        assertThat(walk("/lots", "status", "open", "limit", "9")).containsExactlyInAnyOrderElementsOf(
            whole.stream().filter(one -> !one.path("lotStatus").asText().equals("closed")).toList());
        assertThat(walk("/lots", "status", "inspection_pending", "itemId", project + "-i1")).containsExactlyInAnyOrderElementsOf(whole.stream()
            .filter(one -> one.path("lotStatus").asText().equals("inspection_pending") && one.path("itemId").asText().equals(project + "-i1")).toList());
        assertThat(walk("/lots", "q", "lot-022")).hasSize(10);
        assertThat(walk("/lots", "q", "CODE_4")).hasSize(46);
        assertThat(walk("/lots", "q", "code%4")).isEmpty();
    }

    @Test
    void totalsAreWhatTheRecordsAddUpTo() throws Exception {
        Map<String, BigDecimal> costs = rows("/items").stream().filter(one -> !one.path("unitCost").isNull() && one.path("unitCost").decimalValue().signum() > 0)
            .collect(Collectors.toMap(one -> one.path("itemId").asText(), one -> one.path("unitCost").decimalValue()));
        assertThat(costs).hasSize(3);
        BigDecimal value = BigDecimal.ZERO;
        long uncosted = 0;
        long low = 0;
        for (JsonNode one : rows("/inventories")) {
            BigDecimal cost = costs.get(one.path("itemId").asText());
            low += one.path("stockLevel").asText().equals("low") ? 1 : 0;
            if (cost != null) {
                value = value.add(one.path("quantity").decimalValue().multiply(cost));
            } else if (one.path("quantity").decimalValue().signum() != 0) {
                uncosted++;
            }
        }
        JsonNode totals = data("/inventories/totals");
        assertThat(uncosted).isBetween(50L, 92L);
        assertThat(low).isPositive();
        assertThat(totals.path("records").asLong()).isEqualTo(ROWS);
        assertThat(totals.path("value").decimalValue()).isEqualByComparingTo(value.setScale(4, RoundingMode.HALF_UP));
        assertThat(totals.path("uncosted").asLong()).isEqualTo(uncosted);
        assertThat(totals.path("low").asLong()).isEqualTo(low);

        jdbc.update("update inventory set deleted_yn = 'Y' where project_id = ?", project);
        JsonNode none = data("/inventories/totals");
        assertThat(none.path("records").asLong()).isZero();
        assertThat(none.path("value").decimalValue()).isZero();
    }

    @Test
    void badRequestsAndOutsidersAreRefused() throws Exception {
        for (String path : List.of("/inventories/search", "/lots/search", "/inventories/totals")) {
            assertThat(status(request(path), "outsider")).as(path).isEqualTo(403);
            assertThat(status(get(path), DEMO_OWNER)).as(path).isEqualTo(400);
            if (path.endsWith("/search")) {
                for (String[] bad : new String[][] {{"limit", "0"}, {"cursor", "nonsense"}, {"q", "a\0b"}, {"itemId", "a\0b"}}) {
                    assertThat(status(request(path, bad), DEMO_OWNER)).as(path + " " + bad[0]).isEqualTo(400);
                }
            }
        }
        assertThat(status(request("/lots/search", "status", "lost"), DEMO_OWNER)).isEqualTo(400);
        assertThat(status(request("/lots/search", "expiry", "later"), DEMO_OWNER)).isEqualTo(400);
        assertThat(status(request("/inventories", "itemId", "a\0b"), DEMO_OWNER)).isEqualTo(400);
    }

    private void run(String sql) {
        jdbc.execute(sql.replace("{p}", project).replace("{at}", "timestamptz '2026-01-01 00:00Z' + (g / 10) * interval '1 hour'"));
    }

    /** Every row of the search from the first page to the last. */
    private List<JsonNode> walk(String path, String... params) throws Exception {
        List<JsonNode> found = new ArrayList<>();
        String cursor = null;
        do {
            List<String> asked = new ArrayList<>(List.of(params));
            if (cursor != null) {
                asked.addAll(List.of("cursor", cursor));
            }
            JsonNode page = data(path + "/search", asked.toArray(String[]::new));
            page.path("items").forEach(found::add);
            cursor = page.path("nextCursor").isNull() ? null : page.path("nextCursor").asText();
            assertThat(found).hasSizeLessThanOrEqualTo(ROWS);
        } while (cursor != null);
        return found;
    }

    private List<JsonNode> rows(String path, String... params) throws Exception {
        return StreamSupport.stream(data(path, params).spliterator(), false).toList();
    }

    private JsonNode data(String path, String... params) throws Exception {
        var response = mvc.perform(request(path, params).header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))).andReturn().getResponse();
        assertThat(response.getStatus()).as(path + " " + response.getContentAsString()).isEqualTo(200);
        return mapper.readTree(response.getContentAsString(StandardCharsets.UTF_8)).path("data");
    }

    private int status(MockHttpServletRequestBuilder request, String user) throws Exception {
        return mvc.perform(request.header("Authorization", "Bearer " + jwt.generateAccessToken(user))).andReturn().getResponse().getStatus();
    }

    private MockHttpServletRequestBuilder request(String path, String... params) {
        MockHttpServletRequestBuilder request = get(path).param("projectId", project);
        for (int i = 0; i < params.length; i += 2) {
            request.param(params[i], params[i + 1]);
        }
        return request;
    }
}
