package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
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

/**
 * Inspections, defects, nonconformities and warehouse tasks a page at a time (ADR-103), and their whole lists with the conditions in
 * the query, against the whole lists sorted out here, in a project of its own.
 */
@AutoConfigureMockMvc
class QualityTaskSearchIntegrationTest extends IntegrationTestSupport {

    private static final int ROWS = 230;
    /** Each list, its id and its time. */
    private static final Map<String, String[]> LISTS = Map.of("/quality-inspections", new String[] {"inspectionId", "inspectedAt"},
        "/defects", new String[] {"defectLogId", "loggedAt"}, "/nonconformities", new String[] {"nonconformityId", "raisedAt"},
        "/warehouse-tasks", new String[] {"taskId", "createdAt"});

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;

    private String project;

    /**
     * Items 0 to 4, a LOT and a stock record for each, and two runs. 230 inspections, defects, nonconformities and tasks, ten to an instant,
     * over the items, runs and LOTs in turn, some about no run or LOT, in every status and disposition; the defects of the first 100
     * nonconformities that are not cancelled are linked to them.
     */
    @BeforeEach
    void records() {
        project = "prj-" + UUID.randomUUID().toString().substring(0, 12);
        jdbc.update("insert into project(project_id, project_name, owner_id, time_zone) values (?, ?, ?, 'UTC')", project, project, DEMO_OWNER);
        run("""
            insert into item(item_id, project_id, item_code, item_name, unit_id, lot_manage_yn)
            select '{p}-i' || g, '{p}', 'CODE_' || g, 'Flour ' || g || '%', 'unit_kg', 'Y' from generate_series(0, 4) g
            """);
        run("insert into workflow(workflow_id, project_id, workflow_name) values ('{p}-wf', '{p}', 'Line')");
        run("""
            insert into production_run(production_run_id, project_id, workflow_id, run_number, planned_output_qty)
            select '{p}-r' || g, '{p}', '{p}-wf', substr('{p}', 5) || '-' || g, 5 from generate_series(0, 1) g
            """);
        run("""
            insert into lot_master(lot_id, project_id, item_id, lot_no, lot_status)
            select '{p}-l' || g, '{p}', '{p}-i' || g, 'Batch-' || g, 'available' from generate_series(0, 4) g
            """);
        run("""
            insert into inventory(inventory_id, project_id, item_id, lot_id, quantity, reserved_quantity, available_quantity, location)
            select '{p}-s' || g, '{p}', '{p}-i' || g, '{p}-l' || g, 10, 0, 10, 'A' from generate_series(0, 4) g
            """);
        run("""
            insert into quality_inspection(inspection_id, project_id, item_id, lot_id, production_run_id, inspection_type, result_status, inspected_at)
            select '{p}-q' || g, '{p}', '{p}-i' || g % 5, case when g % 3 <> 0 then '{p}-l' || g % 5 end, case when g % 4 < 2 then '{p}-r' || g % 4 end,
                'Moisture', case when g % 7 = 0 then 'fail' else 'pass' end, {at} from generate_series(1, 230) g
            """);
        run("""
            insert into defect_log(defect_log_id, project_id, item_id, lot_id, production_run_id, defect_type, quantity, resolved_yn, logged_at, logged_by)
            select '{p}-d' || g, '{p}', '{p}-i' || g % 5, case when g % 3 <> 0 then '{p}-l' || g % 5 end, case when g % 4 < 2 then '{p}-r' || g % 4 end,
                'Crack', g, case when g % 5 = 0 then null when g % 2 = 0 then 'Y' else 'N' end, {at}, 'demo-owner' from generate_series(1, 230) g
            """);
        run("""
            insert into nonconformity(nonconformity_id, project_id, ncr_no, title, severity, status, item_id, lot_id, production_run_id, disposition,
                raised_by, raised_at, closed_by, closed_at)
            select '{p}-n' || g, '{p}', 'NCR-' || lpad(g::text, 4, '0'), case when g % 10 = 0 then 'Sour_100%' else 'Crack ' || g end, 'minor', status,
                case when g % 6 <> 0 then '{p}-i' || g % 5 end, case when g % 3 = 1 then '{p}-l' || g % 5 end, case when g % 4 < 2 then '{p}-r' || g % 4 end,
                (array['pending', 'rework', 'return_to_supplier'])[1 + g / 3 % 3], 'demo-owner', {at}, 'demo-owner', case when status <> 'open' then {at} end
            from generate_series(1, 230) g, lateral (select (array['open', 'closed', 'cancelled'])[1 + g % 3] status) s
            """);
        run("insert into nonconformity_defect(nonconformity_defect_id, nonconformity_id, defect_log_id) select '{p}-x' || g, '{p}-n' || g, '{p}-d' || g from generate_series(1, 100) g where g % 3 <> 2");
        run("""
            insert into warehouse_task(task_id, project_id, task_no, task_type, status, inventory_id, item_id, lot_id, quantity, from_location, to_location,
                assigned_to, created_by, created_at, finished_by, finished_at, transfer_id)
            select '{p}-t' || g, '{p}', 'WT-' || lpad(g::text, 4, '0'), 'putaway', status, '{p}-s' || g % 5, '{p}-i' || g % 5, '{p}-l' || g % 5, 1, 'Dock_' || g % 10,
                'Shelf ' || g, case when g % 4 = 0 then 'demo-owner' when g % 4 = 1 then 'demo-viewer' end, 'demo-owner', {at}, 'demo-owner',
                case when status <> 'open' then {at} end, case when status = 'done' then 'tr' || g end
            from generate_series(1, 230) g, lateral (select (array['open', 'done', 'cancelled'])[1 + g % 3] status) s
            """);
    }

    @Test
    void pagesGiveEveryRowOnceNewestFirst() throws Exception {
        for (var list : LISTS.entrySet()) {
            List<JsonNode> whole = rows(list.getKey());
            String id = list.getValue()[0];
            Comparator<JsonNode> newestFirst = Comparator.comparing((JsonNode one) -> time(one, list.getValue()[1])).thenComparing(one -> one.path(id).asText())
                .reversed();
            assertThat(whole).as(list.getKey()).hasSize(ROWS).isSortedAccordingTo(Comparator.comparing((JsonNode one) -> time(one, list.getValue()[1])).reversed());
            // Rows of one instant go by the id; the whole list leaves them in any order.
            assertThat(walk(list.getKey(), "limit", "7")).as(list.getKey()).containsExactlyElementsOf(whole.stream().sorted(newestFirst).toList());
            assertThat(data(list.getKey() + "/search").path("items")).hasSize(100);
        }
    }

    @Test
    void theDatabaseFiltersTheWholeListsAsTheServerDid() throws Exception {
        for (String path : List.of("/quality-inspections", "/defects")) {
            same(path, one -> one.path("productionRunId").asText().equals(project + "-r1"), "productionRunId", project + "-r1");
            same(path, one -> one.path("lotId").asText().equals(project + "-l2"), "lotId", " " + project + "-l2 ");
            same(path, one -> one.path("itemId").asText().equals(project + "-i3"), "itemId", project + "-i3");
            same(path, one -> one.path("itemId").asText().equals(project + "-i1") && one.path("productionRunId").asText().equals(project + "-r0"),
                "itemId", project + "-i1", "productionRunId", project + "-r0");
        }
        same("/defects", one -> !one.path("resolved").asBoolean(), "openOnly", "true");
        same("/nonconformities", one -> one.path("status").asText().equals("closed"), "status", "closed");
        same("/nonconformities", one -> one.path("status").asText().equals("open") && one.path("disposition").asText().equals("return_to_supplier"),
            "status", "open", "disposition", "return_to_supplier");
        same("/nonconformities", one -> one.path("productionRunId").asText().equals(project + "-r1"), "productionRunId", project + "-r1");
        same("/warehouse-tasks", one -> one.path("status").asText().equals("done") && one.path("assignedTo").asText().equals("demo-viewer"),
            "status", "done", "assignedTo", "demo-viewer");
        assertThat(rows("/warehouse-tasks", "status", "lost")).isEmpty();
    }

    @Test
    void thePagesFindAndFilter() throws Exception {
        found("/quality-inspections", one -> !time(one, "inspectedAt").isBefore(OffsetDateTime.parse("2026-01-01T10:00:00Z")), "from", "2026-01-01T19:00:00+09:00");
        found("/defects", one -> !time(one, "loggedAt").isBefore(OffsetDateTime.parse("2026-01-01T10:00:00Z")), "from", "2026-01-01T10:00:00Z");

        found("/nonconformities", one -> one.path("status").asText().equals("cancelled"), "status", "cancelled");
        found("/nonconformities", one -> one.path("title").asText().equals("Sour_100%"), "q", "r_100%");
        found("/nonconformities", one -> one.path("lotNo").asText().equals("Batch-2") && one.path("status").asText().equals("closed"), "q", "batch-2", "status", "closed");
        found("/nonconformities", one -> one.path("itemCode").asText().equals("CODE_4"), "q", "flour 4%");
        found("/nonconformities", one -> one.path("ncrNo").asText().startsWith("NCR-022"), "q", "ncr-022");
        assertThat(walk("/nonconformities", "q", "batch%2")).isEmpty();

        found("/warehouse-tasks", one -> one.path("status").asText().equals("done"), "status", "done");
        found("/warehouse-tasks", one -> one.path("assignedTo").isNull(), "unassigned", "true");
        found("/warehouse-tasks", one -> one.path("assignedTo").asText().equals(DEMO_OWNER), "assignedTo", DEMO_OWNER);
        found("/warehouse-tasks", one -> one.path("fromLocation").asText().equals("Dock_3"), "q", "dock_3");
        found("/warehouse-tasks", one -> one.path("toLocation").asText().startsWith("Shelf 22"), "q", "SHELF 22");
        found("/warehouse-tasks", one -> one.path("lotNo").asText().equals("Batch-1"), "q", "batch-1");
        found("/warehouse-tasks", one -> one.path("itemCode").asText().equals("CODE_0"), "q", "code_0");
        found("/warehouse-tasks", one -> one.path("taskNo").asText().equals("WT-0007"), "q", "wt-0007");
    }

    @Test
    void theSummaryAndTheDefectLinksOfARunOrLotAreParts() throws Exception {
        OffsetDateTime from = OffsetDateTime.parse("2026-01-01T05:00:00Z");
        OffsetDateTime to = OffsetDateTime.parse("2026-01-01T15:00:00Z");
        Predicate<OffsetDateTime> within = at -> !at.isBefore(from) && at.isBefore(to);
        List<JsonNode> inspections = rows("/quality-inspections").stream().filter(one -> within.test(time(one, "inspectedAt"))).toList();
        List<JsonNode> defects = rows("/defects").stream().filter(one -> within.test(time(one, "loggedAt"))).toList();
        JsonNode summary = data("/quality/summary", "from", from.toString(), "to", to.toString());
        assertThat(summary.path("inspections").asInt()).isEqualTo(inspections.size()).isEqualTo(100);
        assertThat(summary.path("failed").asLong()).isEqualTo(inspections.stream().filter(one -> one.path("resultStatus").asText().equals("fail")).count());
        assertThat(summary.path("openDefects").asLong()).isEqualTo(defects.stream().filter(one -> !one.path("resolved").asBoolean()).count());
        assertThat(data("/quality/summary").path("inspections").asInt()).isEqualTo(ROWS);

        List<JsonNode> links = rows("/nonconformities/defect-links");
        assertThat(links).hasSize(67);
        for (String field : List.of("productionRunId", "lotId")) {
            String about = project + (field.equals("lotId") ? "-l1" : "-r1");
            List<String> theirs = rows("/defects", field, about).stream().map(one -> one.path("defectLogId").asText()).toList();
            assertThat(rows("/nonconformities/defect-links", field, about)).as(field).hasSizeBetween(5, 40).containsExactlyElementsOf(
                links.stream().filter(one -> theirs.contains(one.path("defectLogId").asText())).toList());
        }
    }

    @Test
    void badRequestsAndOutsidersAreRefused() throws Exception {
        for (String list : LISTS.keySet()) {
            String path = list + "/search";
            assertThat(status(request(path), "outsider")).as(path).isEqualTo(403);
            assertThat(status(get(path), DEMO_OWNER)).as(path).isEqualTo(400);
            for (String[] bad : new String[][] {{"limit", "501"}, {"cursor", "nonsense"}}) {
                assertThat(status(request(path, bad), DEMO_OWNER)).as(path + " " + bad[0]).isEqualTo(400);
            }
        }
        for (String path : List.of("/nonconformities/search", "/warehouse-tasks/search")) {
            assertThat(status(request(path, "status", "lost"), DEMO_OWNER)).as(path).isEqualTo(400);
            assertThat(status(request(path, "q", "a\0b"), DEMO_OWNER)).as(path).isEqualTo(400);
        }
        for (String path : List.of("/quality-inspections/search", "/defects/search", "/quality/summary")) {
            assertThat(status(request(path, "from", "+12026-01-01T00:00:00Z"), DEMO_OWNER)).as(path).isEqualTo(400);
        }
        for (String list : LISTS.keySet()) {
            assertThat(status(request(list, list.equals("/warehouse-tasks") ? "workOrderId" : "productionRunId", "a\0b"), DEMO_OWNER)).as(list).isEqualTo(400);
        }
        assertThat(status(request("/nonconformities/defect-links", "lotId", "a\0b"), DEMO_OWNER)).isEqualTo(400);
    }

    /** The whole list with a condition is what the whole list without it holds of it. */
    private void same(String path, Predicate<JsonNode> kept, String... params) throws Exception {
        assertThat(rows(path, params)).as(path + " " + String.join(" ", params)).hasSizeBetween(5, 200)
            .containsExactlyInAnyOrderElementsOf(rows(path).stream().filter(kept).toList());
    }

    private void found(String path, Predicate<JsonNode> kept, String... params) throws Exception {
        List<JsonNode> expected = rows(path).stream().filter(kept).toList();
        List<String> asked = new ArrayList<>(List.of(params));
        asked.addAll(List.of("limit", "9"));
        assertThat(walk(path, asked.toArray(String[]::new))).as(path + " " + String.join(" ", params)).isNotEmpty().containsExactlyInAnyOrderElementsOf(expected);
    }

    private static OffsetDateTime time(JsonNode one, String field) {
        return OffsetDateTime.parse(one.path(field).asText());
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
