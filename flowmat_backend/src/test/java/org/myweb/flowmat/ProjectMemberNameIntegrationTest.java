package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;

/** The member list says who each member is, and nothing else about them. */
@AutoConfigureMockMvc
class ProjectMemberNameIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;

    @Test
    void membersCarryTheirNamesAndOutsidersAreRefused() throws Exception {
        String project = "prj-" + UUID.randomUUID().toString().substring(0, 12);
        jdbc.update("insert into project(project_id, project_name, owner_id) values (?, ?, ?)", project, project, DEMO_OWNER);
        String here = user("Kim Baker", "active");
        String withdrawn = user("Lee Gone", "withdrawn");
        String outsider = user("Out Sider", "active");
        member(project, here);
        member(project, withdrawn);
        member(project, "nobody-" + project);

        MockHttpServletResponse answer = list(project, here);
        assertThat(answer.getStatus()).isEqualTo(200);
        JsonNode rows = json.readTree(answer.getContentAsString()).path("data");
        assertThat(rows).hasSize(3);
        for (JsonNode row : rows) {
            assertThat(row.has("userName")).isTrue();
            assertThat(row.path("userName").asText(null)).isEqualTo(row.path("userId").asText().equals(here) ? "Kim Baker" : null);
        }
        assertThat(answer.getContentAsString()).doesNotContain("@test.local", "Lee Gone");
        assertThat(list(project, outsider).getStatus()).isEqualTo(403);
    }

    private MockHttpServletResponse list(String project, String user) throws Exception {
        return mvc.perform(get("/project-members").param("projectId", project).header("Authorization", "Bearer " + jwt.generateAccessToken(user)))
            .andReturn().getResponse();
    }

    private String user(String name, String status) {
        String id = UUID.randomUUID().toString();
        jdbc.update("insert into users(user_id, user_name, user_email, user_pwd, user_birth, user_tel, user_status) "
            + "select ?, ?, ?, user_pwd, user_birth, user_tel, ? from users where user_id = ?", id, name, id + "@test.local", status, DEMO_OWNER);
        return id;
    }

    private void member(String project, String user) {
        jdbc.update("insert into project_member(project_member_id, project_id, user_id, project_role) values (?, ?, ?, 'viewer')",
            UUID.randomUUID().toString(), project, user);
    }
}
