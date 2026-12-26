package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** What places hold and stock narrowed to a place (ADR-103), against what the whole lists say, in a project of its own. */
@AutoConfigureMockMvc
class StockByPlaceIntegrationTest extends IntegrationTestSupport {

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;

    private String project;

    /**
     * WH-A (chilled) holds zone Z1 with bins B0 to B4, B1 of them frozen; WH-B has no condition; L1 and L2 sit in each other. 150 records
     * over the bins, the warehouses, the loop, places not on the list and no place, spelled in different cases and spaces, every 5th
     * empty; items 0 (Chilled), 1 (frozen), 2 (none) in turn. Another project lists a place WH-X.
     */
    @BeforeEach
    void stock() {
        project = "prj-" + UUID.randomUUID().toString().substring(0, 12);
        for (String one : List.of(project, project + "x")) {
            jdbc.update("insert into project(project_id, project_name, owner_id) values (?, ?, ?)", one, one, DEMO_OWNER);
        }
        run("""
            insert into storage_location(location_id, project_id, location_code, location_type, storage_condition) values
                ('{p}-a', '{p}', 'WH-A', 'warehouse', ' Chilled '), ('{p}-b', '{p}', 'WH-B', 'warehouse', null), ('{p}-x', '{p}x', 'WH-X', 'warehouse', null)
            """);
        run("insert into storage_location(location_id, project_id, parent_location_id, location_code, location_type) values ('{p}-z', '{p}', '{p}-a', 'Z1', 'zone')");
        run("""
            insert into storage_location(location_id, project_id, parent_location_id, location_code, location_type, storage_condition)
            select '{p}-b' || g, '{p}', '{p}-z', 'B' || g, 'bin', case when g = 1 then 'Frozen' end from generate_series(0, 4) g
            """);
        run("insert into storage_location(location_id, project_id, location_code, location_type) values ('{p}-l1', '{p}', 'L1', 'zone'), ('{p}-l2', '{p}', 'L2', 'zone')");
        run("update storage_location set parent_location_id = case location_id when '{p}-l1' then '{p}-l2' else '{p}-l1' end where location_id in ('{p}-l1', '{p}-l2')");
        run("""
            insert into item(item_id, project_id, item_code, item_name, unit_id, storage_condition)
            select '{p}-i' || g, '{p}', 'ITEM-' || g, 'Item', 'unit_kg', (array['chilled', 'FROZEN', null])[g + 1] from generate_series(0, 2) g
            """);
        run("""
            insert into inventory(inventory_id, project_id, item_id, quantity, reserved_quantity, available_quantity, location, created_at)
            select '{p}-s' || g, '{p}', '{p}-i' || g % 3, q, 0, q,
                (array['B0', 'b1', ' B1 ', 'B2', 'WH-A', 'wh-b', 'L1', 'L2', 'Old shelf', 'OLD SHELF ', 'Attic', null, ' '])[1 + g % 13],
                timestamptz '2026-01-01 00:00Z' + g * interval '1 minute'
            from generate_series(1, 150) g, lateral (select case when g % 5 = 0 then 0 else g end q) a
            """);
    }

    @Test
    void placesHoldWhatTheirRecordsSay() throws Exception {
        List<JsonNode> places = rows("/storage-locations");
        Map<String, JsonNode> byCode = new HashMap<>();
        Map<String, JsonNode> byId = new HashMap<>();
        places.forEach(one -> {
            byCode.put(one.path("locationCode").asText().toLowerCase(Locale.ROOT), one);
            byId.put(one.path("locationId").asText(), one);
        });
        Map<String, String> conditions = new HashMap<>();
        rows("/items").forEach(one -> conditions.put(one.path("itemId").asText(), one.path("details").path("storageCondition").asText("")));
        Map<String, Integer> records = new HashMap<>();
        Map<String, Set<String>> items = new HashMap<>();
        Map<String, Set<String>> mismatched = new HashMap<>();
        for (JsonNode row : rows("/inventories")) {
            JsonNode place = byCode.get(row.path("location").asText("").trim().toLowerCase(Locale.ROOT));
            if (place == null || row.path("quantity").decimalValue().signum() == 0) {
                continue;
            }
            String at = place.path("locationId").asText();
            String condition = "";
            Set<String> seen = new HashSet<>();
            for (JsonNode one = place; one != null && seen.add(one.path("locationId").asText()); one = byId.get(one.path("parentLocationId").asText())) {
                records.merge(one.path("locationId").asText(), 1, Integer::sum);
                items.computeIfAbsent(one.path("locationId").asText(), id -> new HashSet<>()).add(row.path("itemId").asText());
                condition = condition.isBlank() ? one.path("storageCondition").asText("") : condition;
            }
            String wanted = conditions.get(row.path("itemId").asText());
            if (!wanted.isBlank() && !condition.isBlank() && !wanted.trim().equalsIgnoreCase(condition.trim())) {
                mismatched.computeIfAbsent(at, id -> new HashSet<>()).add(row.path("inventoryId").asText());
            }
        }

        JsonNode answer = data("/storage-locations/stock");
        assertThat(answer.path("places")).hasSize(places.size());
        for (JsonNode place : answer.path("places")) {
            String id = place.path("locationId").asText();
            assertThat(place.path("records").asInt()).as(id).isEqualTo(records.getOrDefault(id, 0));
            assertThat(place.path("items").asInt()).as(id).isEqualTo(items.getOrDefault(id, Set.of()).size());
            assertThat(place.path("mismatched").asInt()).as(id).isEqualTo(mismatched.getOrDefault(id, Set.of()).size());
        }
        // The warehouse counts its bins; the loop ends and counts both ways.
        assertThat(records.get(project + "-a")).isGreaterThan(records.get(project + "-b0") + records.get(project + "-b1"));
        assertThat(records.get(project + "-l1")).isEqualTo(records.get(project + "-l2")).isPositive();
        JsonNode frozen = place(answer, "-b1");
        assertThat(frozen.path("condition").asText()).isEqualTo("Frozen");
        assertThat(frozen.path("wanting")).hasSize(1);
        assertThat(frozen.path("wanting").get(0).path("itemCode").asText()).isEqualTo("ITEM-0");
        assertThat(place(answer, "-b0").path("condition").asText()).isEqualTo("Chilled");
        assertThat(place(answer, "-b").path("mismatched").asInt()).isZero();
        // By the letters alone, once each, though spelled in two ways.
        assertThat(StreamSupport.stream(answer.path("unlisted").spliterator(), false).map(one -> one.asText().toLowerCase(Locale.ROOT)))
            .containsExactly("attic", "old shelf");
    }

    @Test
    void stockIsNarrowedToAPlaceAndThePlacesInside() throws Exception {
        List<JsonNode> whole = rows("/inventories");
        assertThat(rows("/inventories", "location", "wh-a")).hasSizeGreaterThan(40).containsExactlyElementsOf(at(whole, "wh-a", "z1", "b0", "b1", "b2"));
        assertThat(rows("/inventories", "location", "B1")).containsExactlyElementsOf(at(whole, "b1"));
        assertThat(rows("/inventories", "location", "L1")).containsExactlyElementsOf(at(whole, "l1", "l2"));
        assertThat(rows("/inventories", "location", "WH-A", "itemId", project + "-i1")).isNotEmpty().containsExactlyElementsOf(
            at(whole, "wh-a", "b0", "b1", "b2").stream().filter(one -> one.path("itemId").asText().equals(project + "-i1")).toList());
        assertThat(rows("/inventories", "location", "B4")).isEmpty();
    }

    @Test
    void placesOfOthersAndOutsidersAreRefusedAlike() throws Exception {
        // A place of another project is answered as one that does not exist.
        String other = error("/inventories", "location", "WH-X");
        assertThat(other).isEqualTo(error("/inventories", "location", "WH-Y").replace("WH-Y", "WH-X"));
        assertThat(status(request("/inventories", "location", "a\0b"), DEMO_OWNER)).isEqualTo(400);
        assertThat(status(get("/storage-locations/stock"), DEMO_OWNER)).isEqualTo(400);
        assertThat(status(request("/storage-locations/stock"), "outsider")).isEqualTo(403);
        assertThat(status(request("/inventories", "location", "WH-A"), "outsider")).isEqualTo(403);
    }

    private JsonNode place(JsonNode answer, String id) {
        return StreamSupport.stream(answer.path("places").spliterator(), false).filter(one -> one.path("locationId").asText().equals(project + id))
            .findFirst().orElseThrow();
    }

    private static List<JsonNode> at(List<JsonNode> rows, String... codes) {
        return rows.stream().filter(one -> List.of(codes).contains(one.path("location").asText("").trim().toLowerCase(Locale.ROOT))).toList();
    }

    private String error(String path, String... params) throws Exception {
        var response = mvc.perform(request(path, params).header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))).andReturn().getResponse();
        assertThat(response.getStatus()).isEqualTo(400);
        return mapper.readTree(response.getContentAsString(StandardCharsets.UTF_8)).path("message").asText();
    }

    private void run(String sql) {
        jdbc.execute(sql.replace("{p}", project).replace("{at}", "timestamptz '2026-01-01 00:00Z' + (g / 10) * interval '1 hour'"));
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
