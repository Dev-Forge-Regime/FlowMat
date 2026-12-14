package org.myweb.flowmat;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;

/**
 * The operator's test mail (docs/operations/pilot-deployment.md §4) sits behind the existing system permission
 * {@code user:manage}: no login is 401, a user without it is 403, an administrator gets the outcome. Tests have no
 * sender, so the outcome is NOT_CONFIGURED and nothing is dialled.
 */
@AutoConfigureMockMvc
class AdminMailIntegrationTest extends IntegrationTestSupport {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JwtProvider jwtProvider;

    @Test
    void onlyAnAdministratorCanSendATestMail() throws Exception {
        mockMvc.perform(post("/admin/mail/test"))
            .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/admin/mail/test").header("Authorization", bearer("mail-test-outsider")))
            .andExpect(status().isForbidden());
        mockMvc.perform(post("/admin/mail/test").header("Authorization", bearer(DEMO_OWNER)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.status").value("NOT_CONFIGURED"))
            .andExpect(jsonPath("$.data.failure").doesNotExist());
    }

    private String bearer(String userId) {
        return "Bearer " + jwtProvider.generateAccessToken(userId);
    }
}
