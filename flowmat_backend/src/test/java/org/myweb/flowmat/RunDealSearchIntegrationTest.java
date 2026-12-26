package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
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

/**
 * Production runs, flow runs and opportunities a page at a time, and what the deals of each stage add up to (ADR-103), against the
 * whole lists sorted out here as the screens did, in a project of its own.
 */
@AutoConfigureMockMvc
class RunDealSearchIntegrationTest extends IntegrationTestSupport {

    private static final int ROWS = 230;
    private static final Set<String> CLOSED = Set.of("won", "lost");

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;

    private String project;

    /**
     * Two workflows. The first has 230 production runs, ten to an instant, every 3rd for one of ten work orders, and a deleted one, and
     * 230 flow runs; the second one of each. 230 deals with five partners in all five stages, some with no amount or no probability, some
     * with lines, and activities on them with next steps done and not.
     */
    @BeforeEach
    void records() {
        project = "prj-" + UUID.randomUUID().toString().substring(0, 12);
        jdbc.update("insert into project(project_id, project_name, owner_id, time_zone) values (?, ?, ?, 'UTC')", project, project, DEMO_OWNER);
        run("insert into workflow(workflow_id, project_id, workflow_name) select '{p}-w' || g, '{p}', 'Line ' || g from generate_series(1, 2) g");
        run("""
            insert into workflow_revision(workflow_revision_id, workflow_id, revision_no, status, schema_version, snapshot_json, published_by, published_at)
            select '{p}-v' || g, '{p}-w' || g, 1, 'published', 1, '{}', 'demo-owner', now() from generate_series(1, 2) g
            """);
        run("""
            insert into work_order(work_order_id, project_id, workflow_id, work_order_number, work_order_title, work_order_status, target_quantity)
            select '{p}-o' || g, '{p}', '{p}-w1', '{p}-WO_' || g, 'Bread', 'in_progress', 10 from generate_series(0, 9) g
            """);
        run("""
            insert into production_run(production_run_id, project_id, workflow_id, work_order_id, run_number, planned_output_qty, created_at, deleted_yn)
            select '{p}-r' || g, '{p}', '{p}-w' || case when g = 232 then 2 else 1 end, case when g % 3 = 0 then '{p}-o' || g % 10 end,
                substr('{p}', 5) || '-R' || lpad(g::text, 4, '0'), 5, {at}, case when g = 231 then 'Y' else 'N' end from generate_series(1, 232) g
            """);
        run("""
            insert into flow_run(flow_run_id, project_id, workflow_id, workflow_revision_id, run_type, status, input_payload, started_at, ended_at, requested_by,
                execution_mode)
            select '{p}-f' || g, '{p}', '{p}-w' || w, '{p}-v' || w, 'actual', 'finished', jsonb_build_object('n', g), {at}, {at}, 'demo-owner', 'manual'
            from generate_series(1, 231) g, lateral (select case when g = 231 then 2 else 1 end w) x
            """);
        run("""
            insert into partner(partner_id, project_id, partner_code, partner_name, customer_yn, supplier_yn, created_by, created_at)
            select '{p}-c' || g, '{p}', 'C' || g, 'Bakery ' || g || '%', 'Y', 'N', 'demo-owner', now() from generate_series(0, 4) g
            """);
        run("""
            insert into opportunity(opportunity_id, project_id, opportunity_number, partner_id, title, stage, expected_amount, probability, lost_reason,
                version, created_by, created_at)
            select '{p}-d' || g, '{p}', 'OPP-' || lpad(g::text, 4, '0'), '{p}-c' || g % 5, 'Bread_' || g, stage, case when g % 7 <> 0 then 1000 + g * 37 end,
                case when g % 6 <> 0 then g % 101 end, case when stage = 'lost' then 'Price' end, 0, 'demo-owner', {at}
            from generate_series(1, 230) g, lateral (select (array['lead', 'qualified', 'proposal', 'won', 'lost'])[1 + g / 5 % 5] stage) s
            """);
        run("""
            insert into crm_activity(activity_id, project_id, partner_id, opportunity_id, kind, happened_on, summary, next_step, next_step_on, next_step_done_at,
                created_by, created_at)
            select '{p}-a' || g, '{p}', '{p}-c' || g % 5, case when g % 2 = 0 then '{p}-d' || g % 5 + 5 end, 'call', date '2026-01-01' + g % 40, 'Called ' || g,
                case when g % 3 <> 0 then 'Call again' end, case when g % 3 = 1 then date '2026-02-01' + g % 9 end, case when g % 4 = 0 and g % 3 <> 0 then now() end,
                'demo-owner', {at} from generate_series(1, 100) g
            """);
    }

    @Test
    void theRunsOfAWorkflowPageNewestFirst() throws Exception {
        pages("/production-runs", "productionRunId", this::madeAt, "workflowId", project + "-w1");
        pages("/flow-runs", "flowRunId", one -> OffsetDateTime.parse(one.path("startedAt").asText()), "workflowId", project + "-w1");
        assertThat(walk("/production-runs", "workflowId", project + "-w2")).hasSize(1);
        List<JsonNode> runs = rows("/production-runs", "workflowId", project + "-w1");
        same(walk("/production-runs", "workflowId", project + "-w1", "q", "-r022", "limit", "4"), runs, one -> one.path("runNumber").asText().contains("-R022"));
        same(walk("/production-runs", "workflowId", project + "-w1", "q", "wo_3", "limit", "4"), runs, one -> one.path("workOrderNumber").asText().endsWith("WO_3"));
        assertThat(walk("/production-runs", "workflowId", project + "-w1", "q", "wo%3")).isEmpty();
    }

    @Test
    void theDealsPageAndAreFound() throws Exception {
        pages("/opportunities", "opportunityId", one -> OffsetDateTime.parse(one.path("createdAt").asText()), "projectId", project);
        List<JsonNode> deals = rows("/opportunities", "projectId", project);
        same(rows("/opportunities", "projectId", project, "open", "true"), deals, one -> !CLOSED.contains(one.path("stage").asText()));
        same(rows("/opportunities", "projectId", project, "stage", "won"), deals, one -> one.path("stage").asText().equals("won"));
        same(walk("/opportunities", "projectId", project, "stage", "lost", "limit", "9"), deals, one -> one.path("stage").asText().equals("lost"));
        same(walk("/opportunities", "projectId", project, "stage", "won", "q", "bakery 3%", "limit", "4"), deals,
            one -> one.path("stage").asText().equals("won") && one.path("partnerName").asText().equals("Bakery 3%"));
        same(walk("/opportunities", "projectId", project, "q", "bread_22"), deals, one -> one.path("title").asText().startsWith("Bread_22"));
        same(walk("/opportunities", "projectId", project, "q", "opp-0007"), deals, one -> one.path("opportunityNumber").asText().equals("OPP-0007"));
    }

    @Test
    void eachStageAddsUpToWhatTheBoardWorkedOut() throws Exception {
        List<JsonNode> deals = rows("/opportunities", "projectId", project);
        addUp(rows("/opportunities/totals", "projectId", project), deals, 40);
        List<JsonNode> found = walk("/opportunities", "projectId", project, "q", "bakery 3%");
        assertThat(found).hasSizeLessThan(deals.size());
        addUp(rows("/opportunities/totals", "projectId", project, "q", "bakery 3%"), found, 0);
        jdbc.update("delete from crm_activity where project_id = ?", project);
        jdbc.update("delete from opportunity where project_id = ?", project);
        assertThat(rows("/opportunities/totals", "projectId", project)).hasSize(5).allMatch(one -> one.path("count").asInt() == 0 && one.path("amount").asInt() == 0);
    }

    /** Each stage's sums are those of the deals at it, of which there are more than {@code least}. */
    private void addUp(List<JsonNode> totals, List<JsonNode> deals, int least) {
        assertThat(totals).extracting(one -> one.path("stage").asText()).containsExactly("lead", "qualified", "proposal", "won", "lost");
        for (JsonNode total : totals) {
            List<JsonNode> there = deals.stream().filter(one -> one.path("stage").equals(total.path("stage"))).toList();
            assertThat(there).hasSizeGreaterThan(least);
            assertThat(total.path("count").asInt()).isEqualTo(there.size());
            assertThat(total.path("amount").decimalValue()).isPositive().isEqualByComparingTo(sum(there, "expectedAmount"));
            assertThat(total.path("weighted").decimalValue()).isPositive().isEqualByComparingTo(sum(there, "weightedAmount"));
            assertThat(total.path("unjudged").asLong()).isPositive().isEqualTo(there.stream().filter(one -> one.path("weightedAmount").isNull()).count());
        }
    }

    @Test
    void theActivitiesOfADealAndTheNextStepsAreParts() throws Exception {
        List<JsonNode> all = rows("/crm-activities", "projectId", project);
        assertThat(all).hasSize(100);
        assertThat(rows("/crm-activities", "projectId", project, "opportunityId", project + "-d5")).isNotEmpty()
            .containsExactlyElementsOf(all.stream().filter(one -> one.path("opportunityId").asText().equals(project + "-d5")).toList());
        assertThat(rows("/crm-activities", "projectId", project, "partnerId", project + "-c2")).hasSize(20)
            .containsExactlyElementsOf(all.stream().filter(one -> one.path("partnerId").asText().equals(project + "-c2")).toList());
        same(rows("/crm-follow-ups", "projectId", project), all, one -> !one.path("nextStep").isNull() && !one.path("nextStepDone").asBoolean());
    }

    @Test
    void badRequestsAndOutsidersAreRefused() throws Exception {
        for (String[] list : new String[][] {{"/production-runs/search", "workflowId", project + "-w1"}, {"/flow-runs/search", "workflowId", project + "-w1"},
            {"/opportunities/search", "projectId", project}, {"/opportunities/totals", "projectId", project}}) {
            assertThat(status(request(list[0], list[1], list[2]), "outsider")).as(list[0]).isEqualTo(403);
            assertThat(status(get(list[0]), DEMO_OWNER)).as(list[0]).isEqualTo(400);
            if (list[0].endsWith("/search")) {
                assertThat(status(request(list[0], list[1], list[2], "limit", "0"), DEMO_OWNER)).as(list[0]).isEqualTo(400);
                assertThat(status(request(list[0], list[1], list[2], "cursor", "nonsense"), DEMO_OWNER)).as(list[0]).isEqualTo(400);
            }
            if (!list[0].startsWith("/flow")) {
                assertThat(status(request(list[0], list[1], list[2], "q", "a\0b"), DEMO_OWNER)).as(list[0]).isEqualTo(400);
            }
        }
        assertThat(status(request("/opportunities/search", "projectId", project, "stage", "maybe"), DEMO_OWNER)).isEqualTo(400);
        assertThat(status(request("/opportunities", "projectId", project, "stage", "a\0b"), DEMO_OWNER)).isEqualTo(400);
        assertThat(status(request("/crm-activities", "projectId", project, "opportunityId", "a\0b"), DEMO_OWNER)).isEqualTo(400);
    }

    /** Every row of the whole list once, by the time and then the id; the whole list leaves rows of one instant in any order. */
    private void pages(String path, String id, Function<JsonNode, OffsetDateTime> time, String... params) throws Exception {
        List<JsonNode> whole = rows(path, params);
        assertThat(whole).as(path).hasSize(ROWS);
        List<String> asked = new ArrayList<>(List.of(params));
        asked.addAll(List.of("limit", "7"));
        assertThat(walk(path, asked.toArray(String[]::new))).as(path).containsExactlyElementsOf(whole.stream().sorted(Comparator
            .comparing(time).thenComparing(one -> one.path(id).asText()).reversed()).toList());
        assertThat(data(path + "/search", params).path("items")).hasSize(100);
    }

    /** The answer does not say when a run was made. */
    private OffsetDateTime madeAt(JsonNode run) {
        return jdbc.queryForObject("select created_at from production_run where production_run_id = ?", OffsetDateTime.class, run.path("productionRunId").asText());
    }

    private static void same(List<JsonNode> found, List<JsonNode> whole, Predicate<JsonNode> kept) {
        assertThat(found).isNotEmpty().containsExactlyInAnyOrderElementsOf(whole.stream().filter(kept).toList());
    }

    private static BigDecimal sum(List<JsonNode> deals, String field) {
        return deals.stream().map(one -> one.path(field)).filter(one -> !one.isNull()).map(JsonNode::decimalValue).reduce(BigDecimal.ZERO, BigDecimal::add);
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

    private static MockHttpServletRequestBuilder request(String path, String... params) {
        MockHttpServletRequestBuilder request = get(path);
        for (int i = 0; i < params.length; i += 2) {
            request.param(params[i], params[i + 1]);
        }
        return request;
    }
}
