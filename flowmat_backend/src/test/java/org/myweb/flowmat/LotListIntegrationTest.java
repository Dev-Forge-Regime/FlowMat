package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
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

/**
 * What the LOT list used to work out from every LOT, standard and inspection of the project (ADR-103): which LOTs have a receipt
 * check open and when the ones with stock run out. Each answer is compared with that work done here over the whole lists.
 */
@AutoConfigureMockMvc
class LotListIntegrationTest extends IntegrationTestSupport {

    /** More than twice as many as are looked at together. */
    private static final int LOTS = 1_100;

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;

    private String project;

    private record Open(int missing, int failed) {
    }

    /**
     * Items 0 to 4: two required receipt checks and an optional one at any stage; one required at any stage; an optional receipt check;
     * only a production check, one switched off and one deleted; nothing. LOTs over the items in turn, in all six states, every 7th
     * without stock, expiring from 20 days ago to 79 ahead, every 9th never. Inspections of most LOTs, which follow a standard, name
     * none but the same check (in other letters), are of another item, or are of another standard with the same check; the later ones
     * turn the result of some of the earlier.
     */
    @BeforeEach
    void lots() {
        project = "prj-" + UUID.randomUUID().toString().substring(0, 12);
        jdbc.update("insert into project(project_id, project_name, owner_id, time_zone) values (?, ?, ?, 'UTC')", project, project, DEMO_OWNER);
        run("""
            insert into item(item_id, project_id, item_code, item_name, unit_id, lot_manage_yn)
            select '{p}-i' || g, '{p}', 'CODE_' || g, 'Flour ' || g, 'unit_kg', 'Y' from generate_series(0, 4) g
            """);
        run("""
            insert into inspection_standard(standard_id, project_id, item_id, inspection_type, stage, required_yn, active_yn, deleted_yn)
            select '{p}-' || id, '{p}', '{p}-i' || item, kind, stage, required, active, deleted from (values
                ('a', 0, 'Moisture', 'receipt', 'Y', 'Y', 'N'), ('b', 0, 'Colour', 'receipt', 'Y', 'Y', 'N'), ('c', 0, 'Smell', 'any', 'N', 'Y', 'N'),
                ('d', 1, 'Moisture', 'any', 'Y', 'Y', 'N'), ('e', 2, 'Weight', 'receipt', 'N', 'Y', 'N'),
                ('f', 3, 'Moisture', 'production', 'Y', 'Y', 'N'), ('g', 3, 'Colour', 'receipt', 'Y', 'N', 'N'), ('h', 3, 'Smell', 'receipt', 'Y', 'Y', 'Y')
                ) s(id, item, kind, stage, required, active, deleted)
            """);
        run("""
            insert into lot_master(lot_id, project_id, item_id, lot_no, lot_status, expiry_date, created_at)
            select '{p}-l' || g, '{p}', '{p}-i' || g % 5, 'LOT-' || lpad(g::text, 4, '0'),
                (array['available', 'reserved', 'quarantined', 'inspection_pending', 'consumed', 'closed'])[1 + g % 6],
                case when g % 9 <> 0 then (now() at time zone 'UTC')::date - 20 + g % 100 end, timestamptz '2026-01-01 00:00Z' + (g / 10) * interval '1 hour'
            from generate_series(1, 1100) g
            """);
        // Two records a LOT, one of them deleted for every 11th; the stock of every 7th LOT is gone.
        run("""
            insert into inventory(inventory_id, project_id, item_id, lot_id, quantity, reserved_quantity, available_quantity, location, deleted_yn)
            select '{p}-s' || g || side, '{p}', '{p}-i' || g % 5, '{p}-l' || g, q, 0, q, 'P' || side, case when side = 2 and g % 11 = 0 then 'Y' else 'N' end
            from generate_series(1, 1100) g, generate_series(1, 2) side, lateral (select case when g % 7 = 0 then 0 else side * 2.5 end q) a
            """);
        run("""
            insert into quality_inspection(inspection_id, project_id, item_id, lot_id, standard_id, inspection_type, result_status, inspected_at)
            select '{p}-q' || g || '-' || n, '{p}', '{p}-i' || case when (g + n) % 13 = 0 then 4 else g % 5 end, '{p}-l' || g,
                case when (g + n) % 3 = 0 then null when (g + n) % 17 = 0 then '{p}-e'
                    else '{p}-' || (case g % 5 when 0 then (array['a', 'b', 'c'])[1 + (g / 5 + n) % 3] when 1 then 'd' when 2 then 'e' else 'f' end) end,
                (array['MOISTURE', 'colour', 'Smell', 'Weight'])[1 + (g / 5 + n) % 4], case when (g / 5 + n) % 4 = 1 then 'fail' else 'pass' end,
                timestamptz '2026-02-01 00:00Z' + n * interval '1 day'
            from generate_series(1, 1100) g, generate_series(1, 6) n where g % 4 <> 0 and n <= g % 7
            """);
    }

    @Test
    void lotsWithAnOpenReceiptCheckAreTheOnesTheListWorkedOut() throws Exception {
        List<JsonNode> all = rows("/lots");
        assertThat(all).hasSize(LOTS);
        Map<String, Open> open = openChecks(all);
        for (String asked : List.of("missing", "failed")) {
            List<String> expected = all.stream().map(one -> one.path("lotId").asText()).filter(open::containsKey)
                .filter(id -> (asked.equals("missing") ? open.get(id).missing() : open.get(id).failed()) > 0).toList();
            assertThat(expected).as(asked).hasSizeBetween(60, 400);
            for (String limit : List.of("37", "500")) {
                Map<String, Open> counted = new HashMap<>();
                assertThat(walk(counted, "receipt", asked, "limit", limit)).as(asked).doesNotHaveDuplicates().containsExactlyInAnyOrderElementsOf(expected);
                assertThat(counted).as(asked).isEqualTo(expected.stream().collect(Collectors.toMap(id -> id, open::get)));
            }
            List<String> oneItem = all.stream().filter(one -> one.path("itemId").asText().equals(project + "-i0")
                && !one.path("lotStatus").asText().equals("closed")).map(one -> one.path("lotId").asText()).filter(expected::contains).toList();
            assertThat(walk(new HashMap<>(), "receipt", asked, "itemId", project + "-i0", "status", "open", "limit", "9")).isNotEmpty()
                .containsExactlyInAnyOrderElementsOf(oneItem);
            assertThat(walk(new HashMap<>(), "receipt", asked, "q", "CODE_3")).isEmpty();
        }
        // The pages go newest first, as without the condition.
        List<String> order = walk(new HashMap<>(), "limit", "500");
        assertThat(walk(new HashMap<>(), "receipt", "missing", "limit", "37")).isSortedAccordingTo(Comparator.comparing(order::indexOf));
        assertThat(data("/lots/search").path("receiptChecks").isNull()).isTrue();

        jdbc.update("update inspection_standard set active_yn = 'N' where project_id = ?", project);
        assertThat(data("/lots/search", "receipt", "missing").path("items")).isEmpty();
    }

    @Test
    void theOutlookIsWhatTheListWorkedOut() throws Exception {
        LocalDate today = LocalDate.now(ZoneOffset.UTC);
        List<JsonNode> held = rows("/lots").stream()
            .filter(one -> !one.path("expiryDate").isNull() && one.path("quantityOnHand").decimalValue().signum() > 0 && !one.path("lotStatus").asText().equals("closed"))
            .sorted(Comparator.comparing((JsonNode one) -> one.path("expiryDate").asText()).thenComparing(one -> one.path("lotNo").asText())).toList();
        JsonNode outlook = data("/lots/expiry-outlook");
        assertThat(outlook.path("expired")).hasSizeGreaterThan(100).containsExactlyElementsOf(between(held, LocalDate.MIN, today));
        assertThat(outlook.path("weeks")).hasSize(8);
        for (int week = 0; week < 8; week++) {
            LocalDate from = today.plusWeeks(week);
            JsonNode one = outlook.path("weeks").path(week);
            assertThat(one.path("from").asText()).isEqualTo(from.toString());
            assertThat(one.path("to").asText()).isEqualTo(from.plusDays(6).toString());
            assertThat(one.path("lots")).as("week " + week).hasSizeGreaterThan(20).containsExactlyElementsOf(between(held, from, from.plusWeeks(1)));
        }
        assertThat(outlook.path("later").asInt()).isPositive().isEqualTo(between(held, today.plusWeeks(8), LocalDate.MAX).size());
    }

    @Test
    void badRequestsAndOutsidersAreRefused() throws Exception {
        assertThat(status(request("/lots/search", "receipt", "done"), DEMO_OWNER)).isEqualTo(400);
        assertThat(status(request("/lots/expiry-outlook"), "outsider")).isEqualTo(403);
        assertThat(status(get("/lots/expiry-outlook"), DEMO_OWNER)).isEqualTo(400);
        // An address of its own, not a LOT's id.
        jdbc.update("delete from inventory where project_id = ?", project);
        assertThat(data("/lots/expiry-outlook").path("expired")).isEmpty();
    }

    /** The screen's rule: the latest inspection of each active check for receipt or any stage, over the lists the screen read. */
    private Map<String, Open> openChecks(List<JsonNode> all) throws Exception {
        List<JsonNode> standards = rows("/inspection-standards").stream()
            .filter(one -> one.path("active").asBoolean() && !one.path("stage").asText().equals("production")).toList();
        assertThat(standards).hasSize(5);
        Map<String, List<JsonNode>> byLot = rows("/quality-inspections").stream()
            .sorted(Comparator.comparing((JsonNode one) -> OffsetDateTime.parse(one.path("inspectedAt").asText())).reversed())
            .collect(Collectors.groupingBy(one -> one.path("lotId").asText()));
        Map<String, Open> open = new HashMap<>();
        for (JsonNode lot : all) {
            int missing = 0;
            int failed = 0;
            for (JsonNode standard : standards) {
                if (!standard.path("itemId").equals(lot.path("itemId"))) {
                    continue;
                }
                JsonNode latest = byLot.getOrDefault(lot.path("lotId").asText(), List.of()).stream()
                    .filter(one -> one.path("standardId").equals(standard.path("standardId")) || one.path("standardId").isNull()
                        && one.path("itemId").equals(standard.path("itemId"))
                        && one.path("inspectionType").asText().equalsIgnoreCase(standard.path("inspectionType").asText())).findFirst().orElse(null);
                missing += latest == null && standard.path("required").asBoolean() ? 1 : 0;
                failed += latest != null && latest.path("resultStatus").asText().equals("fail") ? 1 : 0;
            }
            if (missing > 0 || failed > 0) {
                open.put(lot.path("lotId").asText(), new Open(missing, failed));
            }
        }
        return open;
    }

    private static List<JsonNode> between(List<JsonNode> held, LocalDate from, LocalDate until) {
        return held.stream().filter(one -> !LocalDate.parse(one.path("expiryDate").asText()).isBefore(from)
            && LocalDate.parse(one.path("expiryDate").asText()).isBefore(until)).toList();
    }

    private void run(String sql) {
        jdbc.execute(sql.replace("{p}", project));
    }

    /** The LOT ids from the first page to the last, and what the pages said of their receipt checks. */
    private List<String> walk(Map<String, Open> counted, String... params) throws Exception {
        List<String> found = new ArrayList<>();
        String cursor = null;
        do {
            List<String> asked = new ArrayList<>(List.of(params));
            if (cursor != null) {
                asked.addAll(List.of("cursor", cursor));
            }
            JsonNode page = data("/lots/search", asked.toArray(String[]::new));
            page.path("items").forEach(one -> found.add(one.path("lotId").asText()));
            page.path("receiptChecks").forEach(one -> counted.put(one.path("lotId").asText(), new Open(one.path("missing").asInt(), one.path("failed").asInt())));
            cursor = page.path("nextCursor").isNull() ? null : page.path("nextCursor").asText();
            assertThat(found).hasSizeLessThanOrEqualTo(LOTS);
        } while (cursor != null);
        return found;
    }

    private List<JsonNode> rows(String path) throws Exception {
        return StreamSupport.stream(data(path).spliterator(), false).toList();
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
