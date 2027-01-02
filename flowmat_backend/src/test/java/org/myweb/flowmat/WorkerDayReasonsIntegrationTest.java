package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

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
import com.fasterxml.jackson.databind.ObjectMapper;

/** Why someone is off or works other hours on a date is for them and the project's owner only (ADR-123). */
@AutoConfigureMockMvc
class WorkerDayReasonsIntegrationTest extends IntegrationTestSupport {

    private static final String DAY_OFF_WHY = "Hospital visit";
    private static final String DAY_WHY = "Family matter";

    @Autowired private MockMvc mockMvc;
    @Autowired private JwtProvider jwtProvider;
    @Autowired private JdbcTemplate jdbc;
    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void onlyTheOwnerAndTheWorkerReadWhy() throws Exception {
        String worker = member("editor");
        String editor = member("editor");
        String viewer = member("viewer");
        String path = workers() + "/" + worker;
        Map<String, Object> week = Map.of("shifts",
            List.of(Map.of("shiftStart", "09:00", "shiftEnd", "17:00", "workDays", List.of(1, 2, 3, 4, 5))));
        body(DEMO_OWNER, put(path + "/shifts"), week);
        body(editor, put(workers() + "/" + editor + "/shifts"), week);
        body(worker, post(path + "/days-off"), Map.of("firstDay", "2041-03-06", "reason", DAY_OFF_WHY));
        body(worker, put(path + "/days/2041-03-07"), Map.of("shifts", List.of(), "reason", DAY_WHY));

        for (String read : List.of(path, workers(), path + "/day-history", path + "/day-history/search")) {
            for (String user : List.of(DEMO_OWNER, worker)) {
                String answer = body(user, get(read), null);
                assertTrue(answer.contains(DAY_OFF_WHY) && answer.contains(DAY_WHY), read);
            }
            for (String user : List.of(editor, viewer)) {
                String answer = body(user, get(read), null);
                assertTrue(answer.contains("2041-03-06") && answer.contains("2041-03-07"), read);
                assertFalse(answer.contains(DAY_OFF_WHY) || answer.contains(DAY_WHY), read);
            }
        }

        // Copying someone's dates brings no reason unless the caller may read it; the owner's copy keeps it.
        String copied = body(editor, post(path + "/days/copy"), Map.of("toUserId", editor));
        assertTrue(copied.contains("2041-03-07"));
        assertFalse(copied.contains(DAY_WHY));
        String editorHistory = body(DEMO_OWNER, get(workers() + "/" + editor + "/day-history"), null);
        assertTrue(editorHistory.contains("2041-03-07"));
        assertFalse(editorHistory.contains(DAY_WHY));
        assertTrue(body(DEMO_OWNER, post(path + "/days/copy"), Map.of("toUserId", editor)).contains(DAY_WHY));
    }

    private String body(String userId, MockHttpServletRequestBuilder request, Object content) throws Exception {
        if (content != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(content));
        }
        return mockMvc.perform(request.header("Authorization", "Bearer " + jwtProvider.generateAccessToken(userId)))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
    }

    private static String workers() {
        return "/projects/" + DEMO_PROJECT + "/workers";
    }

    private String member(String role) {
        String id = UUID.randomUUID().toString();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", id, id + "@test.local", DEMO_OWNER);
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role) values(?,?,?,?)",
            UUID.randomUUID().toString(), DEMO_PROJECT, id, role);
        return id;
    }
}
