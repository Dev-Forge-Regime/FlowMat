package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** Partners from a spreadsheet (docs/architecture/adr/ADR-063-partner-import.md), in a project of its own. */
@AutoConfigureMockMvc
class PartnerImportIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;

    @Test
    void aFileAddsAndChangesPartnersAllOrNone() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Partner import " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        Map<String, Object> dairy = new HashMap<>(Map.of("projectId", project, "partnerName", "Dairy Co", "customer", true,
            "supplier", false, "phone", "02-111-2222"));
        JsonNode existing = call(DEMO_OWNER, post("/partners"), dairy, 200);

        // A dry run says what each row would do and saves nothing; a wrong row stops the whole file.
        List<Map<String, String>> rows = List.of(
            row("C-001", "dairy co", "", "220-81-62517", "", ""),   // finds Dairy Co by name, gives it a code and a number
            row("S-001", "Bottle Works", "공급처", "", "30", ""),     // a new supplier, Korean role word
            row("", "Melon Mart", "both", "220-81-62518", "", ""),  // check digit fails
            row("", "Ghost Co", "", "", "", ""));                  // new, but no role
        JsonNode check = call(DEMO_OWNER, post("/partners/import"), request(project, true, rows, List.of()), 200);
        assertEquals(List.of("update", "create", "error", "error"), actions(check));
        assertTrue(check.path("rows").get(0).path("message").asText().contains("code"));
        assertTrue(check.path("rows").get(2).path("message").asText().contains("check digit"));
        assertTrue(check.path("rows").get(3).path("message").asText().contains("role"));
        assertFalse(call(DEMO_OWNER, post("/partners/import"), request(project, false, rows, List.of()), 200).path("applied").asBoolean());
        assertEquals(1, list(project).size());

        // Leaving the wrong rows out saves the rest in one go.
        JsonNode saved = call(DEMO_OWNER, post("/partners/import"), request(project, false, rows, List.of(3, 4)), 200);
        assertTrue(saved.path("applied").asBoolean());
        assertEquals(1, saved.path("created").asInt());
        assertEquals(1, saved.path("updated").asInt());
        assertEquals(2, saved.path("skipped").asInt());
        JsonNode after = list(project);
        assertEquals(2, after.size());
        JsonNode bottles = after.get(0);
        assertEquals("Bottle Works", bottles.path("partnerName").asText());
        assertTrue(bottles.path("supplier").asBoolean());
        assertFalse(bottles.path("customer").asBoolean());
        assertEquals(30, bottles.path("paymentTermsDays").asInt());
        JsonNode changed = after.get(1);
        assertEquals(existing.path("partnerId").asText(), changed.path("partnerId").asText());
        assertEquals("C-001", changed.path("partnerCode").asText());
        assertEquals("220-81-62517", changed.path("businessNumber").asText());
        assertEquals("02-111-2222", changed.path("phone").asText(), "a blank cell keeps the value");
        assertEquals(1, changed.path("version").asLong());

        // The same file again changes nothing; a code finds its partner, and a row cannot take another partner's name or code.
        assertEquals(List.of("unchanged", "unchanged", "skipped", "skipped"),
            actions(call(DEMO_OWNER, post("/partners/import"), request(project, true, rows, List.of(3, 4)), 200)));
        JsonNode clash = call(DEMO_OWNER, post("/partners/import"), request(project, true, List.of(
            row("C-001", "Bottle Works", "", "", "", ""),
            row("S-002", "Dairy Co", "customer", "", "", ""),
            row("C-002", "Fresh Farm", "customer", "", "", ""),
            row("c-002", "Fresh Field", "customer", "", "", "")), List.of()), 200);
        assertEquals(List.of("error", "error", "create", "error"), actions(clash));

        // A row can switch a partner off; the next import still finds it.
        JsonNode off = call(DEMO_OWNER, post("/partners/import"), request(project, false,
            List.of(row("S-001", "", "", "", "", "N")), List.of()), 200);
        assertTrue(off.path("applied").asBoolean());
        assertEquals("switched off", off.path("rows").get(0).path("message").asText());
        assertEquals(1, list(project).size());

        // A wrong row does not hold its partner for a later row; a null row is a bad request, not a server error.
        Map<String, String> badMail = row("C-001", "", "", "", "", "");
        badMail.put("email", "not-an-address");
        Map<String, String> phone = row("C-001", "", "", "", "", "");
        phone.put("phone", "02-333-4444");
        assertEquals(List.of("error", "update"), actions(call(DEMO_OWNER, post("/partners/import"),
            request(project, true, List.of(badMail, phone), List.of()), 200)));
        List<Map<String, String>> withNull = new ArrayList<>();
        withNull.add(null);
        call(DEMO_OWNER, post("/partners/import"), Map.of("projectId", project, "dryRun", true, "rows", withNull), 400);

        // Viewers cannot import.
        String viewer = member(project, "viewer");
        call(viewer, post("/partners/import"), request(project, true, rows, List.of()), 403);
    }

    private static Map<String, String> row(String code, String name, String role, String businessNumber, String terms, String active) {
        Map<String, String> row = new HashMap<>();
        row.put("partnerCode", code);
        row.put("partnerName", name);
        row.put("role", role);
        row.put("businessNumber", businessNumber);
        row.put("paymentTermsDays", terms);
        row.put("active", active);
        return row;
    }

    private static Map<String, Object> request(String projectId, boolean dryRun, List<Map<String, String>> rows, List<Integer> skip) {
        return Map.of("projectId", projectId, "dryRun", dryRun, "rows", rows, "skipRows", skip);
    }

    private static List<String> actions(JsonNode result) {
        List<String> actions = new ArrayList<>();
        result.path("rows").forEach(row -> actions.add(row.path("action").asText()));
        return actions;
    }

    private JsonNode list(String project) throws Exception {
        return call(DEMO_OWNER, get("/partners").param("projectId", project), null, 200);
    }

    private String member(String projectId, String role) {
        String id = UUID.randomUUID().toString();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", id, id + "@test.local", DEMO_OWNER);
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role) values(?,?,?,?)",
            UUID.randomUUID().toString(), projectId, id, role);
        return id;
    }

    private JsonNode call(String user, MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(user));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        JsonNode parsed = mapper.readTree(response.getContentAsString());
        assertEquals(expected, response.getStatus(), parsed.path("message").asText());
        return parsed.path("data");
    }
}
