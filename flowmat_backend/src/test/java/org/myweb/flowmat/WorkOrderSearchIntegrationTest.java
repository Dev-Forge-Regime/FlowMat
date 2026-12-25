package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.function.Predicate;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** Work orders a page at a time, the open ones and the counts (ADR-103), against what the whole list says, in a project of its own. */
@AutoConfigureMockMvc
class WorkOrderSearchIntegrationTest extends IntegrationTestSupport {

    private static final int ORDERS = 230;
    private static final Predicate<JsonNode> OPEN = one -> !List.of("completed", "cancelled").contains(one.path("workOrderStatus").asText());

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;

    private String project;

    /**
     * Orders 1 to 230, ten to an instant, in the five states in turn; every 3rd without a planned end, the others planned to end
     * around now. Two finished runs and a simulation for every 2nd, an optional material for every 4th, and a deleted order.
     */
    @BeforeEach
    void orders() {
        project = "prj-" + UUID.randomUUID().toString().substring(0, 12);
        jdbc.update("insert into project(project_id, project_name, owner_id) values (?, ?, ?)", project, project, DEMO_OWNER);
        run("insert into workflow(workflow_id, project_id, workflow_name) values ('{p}-wf', '{p}', 'Line')");
        run("""
            insert into work_order(work_order_id, project_id, workflow_id, work_order_number, work_order_title, work_order_status, target_quantity,
                planned_start_at, planned_end_at, created_at, deleted_yn)
            select '{p}-wo' || g, '{p}', '{p}-wf', '{p}-' || lpad(g::text, 4, '0'), case when g % 10 = 0 then 'Bread_100%' else 'Cake ' || g end,
                (array['draft', 'approved', 'in_progress', 'completed', 'cancelled'])[1 + g % 5], 10 + g, now() - interval '30 days',
                case when g % 3 <> 0 then now() + (g - 115) * interval '1 day' + interval '1 hour' end,
                timestamptz '2026-01-01 00:00Z' + (g / 10) * interval '1 hour', case when g = 231 then 'Y' else 'N' end
            from generate_series(1, 231) g
            """);
        run("""
            insert into production_run(production_run_id, project_id, workflow_id, work_order_id, run_number, run_type, run_status, planned_output_qty,
                actual_output_qty)
            select '{p}-r' || g || k, '{p}', '{p}-wf', '{p}-wo' || g, substr('{p}', 5) || '-' || g || k, case when k = 's' then 'simulation' else 'actual' end,
                'finished', 5, 1.5 from generate_series(2, 230, 2) g, unnest(array['a', 'b', 's']) k
            """);
        run("""
            insert into production_run(production_run_id, project_id, workflow_id, run_number, planned_output_qty)
            values ('{p}-alone', '{p}', '{p}-wf', substr('{p}', 5) || '-alone', 5)
            """);
        run("""
            insert into work_order_optional_item(work_order_optional_item_id, work_order_id, item_id)
            select '{p}-oi' || g, '{p}-wo' || g, 'item-' || g from generate_series(4, 230, 4) g
            """);
    }

    @Test
    void pagesGiveEveryOrderOnceNewestFirst() throws Exception {
        List<JsonNode> whole = rows("/work-orders");
        assertThat(whole).hasSize(ORDERS).anySatisfy(one -> {
            assertThat(one.path("producedQuantity").decimalValue()).isEqualByComparingTo("3.0");
            assertThat(one.path("runCount").asInt()).isEqualTo(3);
            assertThat(one.path("optionalItemIds")).hasSize(1);
        });
        // The old list leaves orders of one instant in any order; the pages go by the id then.
        List<JsonNode> pages = walk("limit", "7");
        assertThat(pages).containsExactlyInAnyOrderElementsOf(whole);
        assertThat(ids(pages)).isEqualTo(jdbc.queryForList(
            "select work_order_id from work_order where project_id = ? and deleted_yn = 'N' order by created_at desc, work_order_id desc", String.class, project));
        JsonNode first = data("/work-orders/search");
        assertThat(first.path("items")).hasSize(100);
        assertThat(first.path("nextCursor").asText()).isNotBlank();
    }

    @Test
    void theDatabaseFiltersAndSearches() throws Exception {
        for (String status : List.of("draft", "approved", "in_progress", "completed", "cancelled")) {
            assertThat(walk("status", status, "limit", "9")).as(status).hasSize(46)
                .containsExactlyInAnyOrderElementsOf(rows("/work-orders").stream().filter(one -> one.path("workOrderStatus").asText().equals(status)).toList());
        }
        assertThat(ids(walk("q", (project + "-0007").toUpperCase(java.util.Locale.ROOT)))).containsExactly(project + "-wo7");
        assertThat(walk("q", "bread_100%", "limit", "5")).hasSize(23);
        assertThat(walk("q", "bread%100")).isEmpty();
        assertThat(walk("q", "cake 12", "status", "draft")).extracting(one -> one.path("workOrderTitle").asText()).containsExactly("Cake 125");
    }

    @Test
    void openOrdersAndCountsAreWhatTheWholeListSays() throws Exception {
        List<JsonNode> whole = rows("/work-orders");
        List<JsonNode> open = whole.stream().filter(OPEN).toList();
        assertThat(rows("/work-orders/open")).hasSize(138).containsExactlyInAnyOrderElementsOf(open);

        OffsetDateTime now = OffsetDateTime.now();
        long late = open.stream().filter(one -> !one.path("plannedEndAt").isNull() && OffsetDateTime.parse(one.path("plannedEndAt").asText()).isBefore(now)).count();
        JsonNode totals = data("/work-orders/totals");
        assertThat(late).isBetween(20L, 100L);
        assertThat(totals.path("total").asLong()).isEqualTo(ORDERS);
        assertThat(totals.path("open").asLong()).isEqualTo(138);
        assertThat(totals.path("inProgress").asLong()).isEqualTo(46);
        assertThat(totals.path("late").asLong()).isEqualTo(late);

        jdbc.update("update work_order set deleted_yn = 'Y' where project_id = ?", project);
        assertThat(rows("/work-orders/open")).isEmpty();
        assertThat(data("/work-orders/totals").path("total").asLong()).isZero();
        assertThat(data("/work-orders/totals").path("late").asLong()).isZero();
    }

    @Test
    void runsNameTheirWorkOrder() throws Exception {
        List<JsonNode> runs = StreamSupport.stream(read(get("/production-runs").param("workflowId", project + "-wf")).spliterator(), false).toList();
        assertThat(runs).hasSize(346).allSatisfy(one -> {
            if (one.path("workOrderId").isNull()) {
                assertThat(one.path("workOrderNumber").isNull()).isTrue();
            } else {
                String number = one.path("workOrderId").asText().substring((project + "-wo").length());
                assertThat(one.path("workOrderNumber").asText()).isEqualTo(project + "-" + "0".repeat(4 - number.length()) + number);
            }
        });
        assertThat(read(get("/production-runs/" + project + "-r2a")).path("workOrderNumber").asText()).isEqualTo(project + "-0002");
        assertThat(read(get("/production-runs/" + project + "-alone")).path("workOrderNumber").isNull()).isTrue();
    }

    @Test
    void badRequestsAndOutsidersAreRefused() throws Exception {
        for (String[] bad : new String[][] {{"limit", "0"}, {"limit", "501"}, {"cursor", "nonsense"}, {"status", "lost"}, {"q", "a\0b"}}) {
            assertThat(status(request("/work-orders/search", bad), DEMO_OWNER)).as(bad[0]).isEqualTo(400);
        }
        for (String path : List.of("/work-orders/search", "/work-orders/open", "/work-orders/totals")) {
            assertThat(status(request(path), "outsider")).as(path).isEqualTo(403);
            assertThat(status(get(path), DEMO_OWNER)).as(path).isEqualTo(400);
        }
    }

    private void run(String sql) {
        jdbc.execute(sql.replace("{p}", project));
    }

    private static List<String> ids(List<JsonNode> orders) {
        return orders.stream().map(one -> one.path("workOrderId").asText()).toList();
    }

    /** Every row of the search from the first page to the last. */
    private List<JsonNode> walk(String... params) throws Exception {
        List<JsonNode> found = new ArrayList<>();
        String cursor = null;
        do {
            List<String> asked = new ArrayList<>(List.of(params));
            if (cursor != null) {
                asked.addAll(List.of("cursor", cursor));
            }
            JsonNode page = data("/work-orders/search", asked.toArray(String[]::new));
            page.path("items").forEach(found::add);
            cursor = page.path("nextCursor").isNull() ? null : page.path("nextCursor").asText();
            assertThat(found).hasSizeLessThanOrEqualTo(ORDERS);
        } while (cursor != null);
        return found;
    }

    private List<JsonNode> rows(String path) throws Exception {
        return StreamSupport.stream(data(path).spliterator(), false).toList();
    }

    private JsonNode data(String path, String... params) throws Exception {
        return read(request(path, params));
    }

    private JsonNode read(MockHttpServletRequestBuilder request) throws Exception {
        var response = mvc.perform(request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(200);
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
