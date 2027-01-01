package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Collections;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

/** Items read by id, deleted ones too, for the project's readers only. */
@AutoConfigureMockMvc
class ItemLookupIntegrationTest extends IntegrationTestSupport {

    @Autowired private MockMvc mockMvc;
    @Autowired private JwtProvider jwtProvider;
    @Autowired private ObjectMapper objectMapper;

    @Test
    void namesTheProjectsItemsDeletedOnesTooAndLeavesTheRestOut() throws Exception {
        String kept = create();
        String gone = create();
        mockMvc.perform(delete("/items/" + gone).header("Authorization", bearer(DEMO_OWNER))).andExpect(status().isOk());

        String body = mockMvc.perform(get("/items/lookup").param("projectId", DEMO_PROJECT)
                .param("itemIds", kept + "," + gone + ",no-such-item," + kept)
                .header("Authorization", bearer(DEMO_OWNER)))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();

        JsonNode rows = objectMapper.readTree(body).path("data");
        assertThat(rows.findValuesAsText("itemId")).containsExactlyInAnyOrder(kept, gone);
        for (JsonNode row : rows) {
            assertThat(row.path("deleted").asBoolean()).isEqualTo(row.path("itemId").asText().equals(gone));
            assertThat(row.path("itemCode").asText()).startsWith("LOOK-");
            assertThat(row.path("itemName").asText()).isEqualTo("Looked up");
        }
    }

    @Test
    void refusesSomeoneWhoCannotReadTheProjectAndMoreThanTwoHundredIds() throws Exception {
        String id = create();
        mockMvc.perform(get("/items/lookup").param("projectId", DEMO_PROJECT).param("itemIds", id)
                .header("Authorization", bearer("nobody-" + UUID.randomUUID())))
            .andExpect(status().is4xxClientError());
        mockMvc.perform(get("/items/lookup").param("projectId", DEMO_PROJECT)
                .param("itemIds", String.join(",", Collections.nCopies(201, id)))
                .header("Authorization", bearer(DEMO_OWNER)))
            .andExpect(status().isBadRequest());
    }

    private String create() throws Exception {
        String code = "LOOK-" + UUID.randomUUID().toString().substring(0, 8);
        String body = mockMvc.perform(post("/items").header("Authorization", bearer(DEMO_OWNER))
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("projectId", DEMO_PROJECT, "itemCode", code, "itemName", "Looked up"))))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(body).path("data").path("itemId").asText();
    }

    private String bearer(String userId) {
        return "Bearer " + jwtProvider.generateAccessToken(userId);
    }
}
