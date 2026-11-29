package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** A project's customers and suppliers in one list (docs/architecture/adr/ADR-051-partner.md), in a project of its own. */
@AutoConfigureMockMvc
class PartnerIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private PartnerQuery partnerQuery;

    @Test
    void aProjectListsItsCustomersAndSuppliersOnce() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Partners " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();

        // A partner has a name and at least one role; a business number passes its check digit.
        call(DEMO_OWNER, post("/partners"), partner(project, " ", true, false, null), 400);
        call(DEMO_OWNER, post("/partners"), partner(project, "Dairy Co", false, false, null), 400);
        call(DEMO_OWNER, post("/partners"), partner(project, "Dairy Co", true, false, "220-81-62518"), 400);
        call(DEMO_OWNER, post("/partners"), partner(project, "Dairy Co", true, false, "220-81-6251"), 400);
        JsonNode dairy = call(DEMO_OWNER, post("/partners"), partner(project, " Dairy Co ", true, true, "2208162517"), 200);
        assertEquals("Dairy Co", dairy.path("partnerName").asText());
        assertEquals("220-81-62517", dairy.path("businessNumber").asText());
        assertTrue(dairy.path("customer").asBoolean());
        assertTrue(dairy.path("supplier").asBoolean());
        assertEquals(30, dairy.path("paymentTermsDays").asInt());
        assertTrue(dairy.path("active").asBoolean());
        assertEquals(0, dairy.path("version").asLong());

        // Names and codes are the project's own, ignoring case.
        call(DEMO_OWNER, post("/partners"), partner(project, "dairy co", true, false, null), 409);
        Map<String, Object> mart = partner(project, "Melon Mart", true, false, null);
        mart.put("partnerCode", "C-001");
        JsonNode melonMart = call(DEMO_OWNER, post("/partners"), mart, 200);
        Map<String, Object> clash = partner(project, "Bottle Works", false, true, null);
        clash.put("partnerCode", "c-001");
        call(DEMO_OWNER, post("/partners"), clash, 409);
        clash.put("partnerCode", "S-001");
        JsonNode bottles = call(DEMO_OWNER, post("/partners"), clash, 200);

        // Listed by name, by role, by a search over name, code and business number.
        assertEquals(List.of("Bottle Works", "Dairy Co", "Melon Mart"), names(call(DEMO_OWNER, get("/partners").param("projectId", project), null, 200)));
        assertEquals(List.of("Dairy Co", "Melon Mart"), names(call(DEMO_OWNER, get("/partners").param("projectId", project).param("role", "customer"), null, 200)));
        assertEquals(List.of("Bottle Works", "Dairy Co"), names(call(DEMO_OWNER, get("/partners").param("projectId", project).param("role", "supplier"), null, 200)));
        assertEquals(List.of("Dairy Co"), names(call(DEMO_OWNER, get("/partners").param("projectId", project).param("q", "220-81"), null, 200)));
        assertEquals(List.of("Melon Mart"), names(call(DEMO_OWNER, get("/partners").param("projectId", project).param("q", "c-0"), null, 200)));
        call(DEMO_OWNER, get("/partners").param("projectId", project).param("role", "investor"), null, 400);

        // Switched off from the version the editor loaded; a stale version is refused; switched-off partners are left out.
        String dairyPath = "/partners/" + dairy.path("partnerId").asText();
        Map<String, Object> off = partner(project, "Dairy Co", true, true, "220-81-62517");
        off.put("active", false);
        off.put("expectedVersion", 0);
        JsonNode switchedOff = call(DEMO_OWNER, put(dairyPath), off, 200);
        assertFalse(switchedOff.path("active").asBoolean());
        assertEquals(1, switchedOff.path("version").asLong());
        call(DEMO_OWNER, put(dairyPath), off, 409);
        assertEquals(List.of("Bottle Works", "Melon Mart"), names(call(DEMO_OWNER, get("/partners").param("projectId", project), null, 200)));
        assertEquals(3, call(DEMO_OWNER, get("/partners").param("projectId", project).param("includeInactive", "true"), null, 200).size());

        // A rename cannot take another partner's name.
        Map<String, Object> rename = partner(project, "MELON MART", false, true, null);
        rename.put("expectedVersion", 0);
        call(DEMO_OWNER, put("/partners/" + bottles.path("partnerId").asText()), rename, 409);

        // Other modules read a partner by id within its project only (decision 5).
        assertEquals("Melon Mart", partnerQuery.find(project, melonMart.path("partnerId").asText()).orElseThrow().partnerName());
        assertTrue(partnerQuery.find("another-project", melonMart.path("partnerId").asText()).isEmpty());

        // Members read the list, only writers change it, outsiders do neither.
        String viewer = member(project, "viewer");
        assertEquals("Melon Mart", call(viewer, get("/partners/" + melonMart.path("partnerId").asText()), null, 200).path("partnerName").asText());
        call(viewer, post("/partners"), partner(project, "Viewer Co", true, false, null), 403);
        call("unrelated-user", get("/partners").param("projectId", project), null, 403);
        call("unrelated-user", get("/partners/" + melonMart.path("partnerId").asText()), null, 403);
    }

    private static List<String> names(JsonNode partners) {
        List<String> names = new ArrayList<>();
        partners.forEach(one -> names.add(one.path("partnerName").asText()));
        return names;
    }

    private static Map<String, Object> partner(String projectId, String name, boolean customer, boolean supplier, String businessNumber) {
        Map<String, Object> body = new HashMap<>();
        body.put("projectId", projectId);
        body.put("partnerName", name);
        body.put("customer", customer);
        body.put("supplier", supplier);
        body.put("businessNumber", businessNumber);
        body.put("contactName", "Kim");
        body.put("phone", "010-1234-5678");
        body.put("email", "kim@example.com");
        body.put("paymentTermsDays", 30);
        return body;
    }

    /** A new member of a project. */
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
