package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.HashMap;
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

/**
 * Editions (docs/architecture/adr/ADR-059-editions.md): a project has everything on until its owner chooses; an ERP edition answers
 * partners, sales and the always-on items and stock, and refuses process flows and MES with a reason; MES needs process flows;
 * only the owner chooses, from the version loaded.
 */
@AutoConfigureMockMvc
class ProjectEditionIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;

    @Test
    void anErpEditionAnswersErpAndRefusesProcessFlowsAndMes() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Edition " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        String editor = member(project, "editor");
        String path = "/projects/" + project + "/edition";

        // Everything is on until the owner chooses.
        JsonNode first = call(editor, get(path), null, 200);
        assertTrue(first.path("erp").asBoolean() && first.path("mes").asBoolean() && first.path("flow").asBoolean());
        assertEquals(0, first.path("version").asLong());
        call(DEMO_OWNER, get("/workflows").param("projectId", project), null, 200);
        call(DEMO_OWNER, get("/work-orders").param("projectId", project), null, 200);

        // Refused: an editor choosing, nothing on, MES without process flows, a version that is not the one loaded.
        call(editor, put(path), edition(true, false, false, 0L), 403);
        call(DEMO_OWNER, put(path), edition(false, false, false, 0L), 400);
        call(DEMO_OWNER, put(path), edition(true, true, false, 0L), 400);
        call(DEMO_OWNER, put(path), edition(true, false, false, 3L), 409);

        // ERP only: partners, sales, items and stock answer; process flows and MES do not, for reading or writing.
        assertEquals(1, call(DEMO_OWNER, put(path), edition(true, false, false, 0L), 200).path("version").asLong());
        call(editor, get("/partners").param("projectId", project), null, 200);
        call(editor, get("/sales-orders").param("projectId", project), null, 200);
        call(editor, get("/items").param("projectId", project), null, 200);
        call(editor, get("/inventories").param("projectId", project), null, 200);
        JsonNode refused = call(editor, get("/workflows").param("projectId", project), null, 403);
        call(editor, post("/workflows"), Map.of("projectId", project, "workflowName", "Line " + tag, "workflowType", "main"), 403);
        call(editor, get("/work-orders").param("projectId", project), null, 403);
        assertTrue(lastMessage.contains("leaves out MES"), lastMessage);
        assertTrue(refused.isMissingNode() || refused.isNull());
        assertEquals(0, count("select count(*) from workflow where project_id = ?", project));

        // The owner turns process flows and MES back on; nothing made before was lost.
        call(DEMO_OWNER, put(path), edition(false, true, true, 1L), 200);
        call(editor, get("/workflows").param("projectId", project), null, 200);
        call(editor, get("/partners").param("projectId", project), null, 403);
        assertTrue(lastMessage.contains("leaves out ERP"), lastMessage);
        call(DEMO_OWNER, put(path), edition(true, true, true, 2L), 200);
        call(editor, get("/partners").param("projectId", project), null, 200);
        call("unrelated-user", get(path), null, 403);
    }

    private String lastMessage = "";

    private static Map<String, Object> edition(boolean erp, boolean mes, boolean flow, Long expectedVersion) {
        Map<String, Object> body = new HashMap<>(Map.of("erp", erp, "mes", mes, "flow", flow));
        body.put("expectedVersion", expectedVersion);
        return body;
    }

    private int count(String sql, String argument) {
        Integer found = jdbc.queryForObject(sql, Integer.class, argument);
        return found == null ? 0 : found;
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
        String content = response.getContentAsString();
        JsonNode parsed = content.isBlank() ? mapper.createObjectNode() : mapper.readTree(content);
        lastMessage = parsed.path("message").asText();
        assertEquals(expected, response.getStatus(), lastMessage);
        return parsed.path("data");
    }
}
