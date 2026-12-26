package org.myweb.flowmat.domain.workflow.editor.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.myweb.flowmat.IntegrationTestSupport;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * Document version 7 (ADR-042): the editor package's own fixtures, every accepted one taken and stored as version 7 and
 * every rejected one refused, and what makes a document 7 when it is changed element by element.
 */
@AutoConfigureMockMvc
class EditorVersion7IntegrationTest extends IntegrationTestSupport {
    private static final Path FIXTURES = Path.of("src", "test", "resources", "editor", "version-7");
    /** The fields the API gives an element of its own; the editor's others are its {@code geometry}. */
    private static final Set<String> ELEMENT_FIELDS = Set.of("id", "type", "x", "y", "width", "height", "rotation",
        "opacity", "parentId", "locked", "hidden", "order", "layerId", "byLayer", "style");

    @Autowired private MockMvc mockMvc;
    @Autowired private JwtProvider jwtProvider;
    @Autowired private ObjectMapper mapper;

    static Stream<Path> accepted() throws IOException {
        return files("accept");
    }

    static Stream<Path> rejected() throws IOException {
        return files("reject");
    }

    private static Stream<Path> files(String folder) throws IOException {
        try (Stream<Path> found = Files.list(FIXTURES.resolve(folder))) {
            List<Path> files = found.sorted().toList();
            assertThat(files).isNotEmpty();
            return files.stream();
        }
    }

    @ParameterizedTest
    @MethodSource("accepted")
    void anAcceptedFixtureIsStoredAsVersion7(Path file) throws Exception {
        String workflow = workflow();
        ObjectNode body = fixture(file);
        JsonNode saved = data(DEMO_OWNER, put(path(workflow)), body);
        assertThat(saved.path("schemaVersion").asInt()).isEqualTo(7);
        assertThat(data(DEMO_OWNER, get(path(workflow)), null)).isEqualTo(saved);
        for (JsonNode sent : body.path("elements")) {
            JsonNode stored = byId(saved.path("elements"), sent.path("id").asText());
            assertThat(stored.path("geometry")).isEqualTo(sent.path("geometry"));
            assertThat(stored.path("style")).isEqualTo(sent.path("style"));
        }
        for (String part : List.of("blocks", "layouts", "dimensionStyles")) {
            assertThat(saved.path(part)).isEqualTo(body.path(part));
        }
    }

    @ParameterizedTest
    @MethodSource("rejected")
    void aRejectedFixtureIsRefused(Path file) throws Exception {
        String workflow = workflow();
        call(DEMO_OWNER, put(path(workflow)), fixture(file)).andExpect(status().isBadRequest());
        assertThat(data(DEMO_OWNER, get(path(workflow)), null).path("version").asInt()).isZero();
    }

    @Test
    void theElementsContentMakesTheVersionAndTakingItAwayLowersIt() throws Exception {
        String workflow = workflow();
        ObjectNode balloon = fixture(FIXTURES.resolve("accept/leader-branches-and-balloon.json"));
        ObjectNode leader = (ObjectNode) balloon.path("elements").get(0).deepCopy();
        ObjectNode plain = leader.deepCopy();
        ((ObjectNode) plain.path("geometry")).remove(List.of("branches", "frame"));
        JsonNode saved = data(DEMO_OWNER, put(path(workflow)), balloon);
        assertThat(saved.path("schemaVersion").asInt()).isEqualTo(7);
        JsonNode changed = data(DEMO_OWNER, patch(path(workflow) + "/elements"),
            Map.of("changes", List.of(Map.of("element", plain, "baseVersion", 1))));
        assertThat(changed.path("schemaVersion").asInt()).isEqualTo(3);
        JsonNode again = data(DEMO_OWNER, patch(path(workflow) + "/elements"),
            Map.of("changes", List.of(Map.of("element", leader, "baseVersion", 2))));
        assertThat(again.path("schemaVersion").asInt()).isEqualTo(7);
    }

    private String workflow() throws Exception {
        return data(DEMO_OWNER, post("/workflows"), Map.of("projectId", DEMO_PROJECT,
            "workflowName", "Version 7 " + UUID.randomUUID())).path("workflowId").asText();
    }

    private static String path(String workflow) {
        return "/workflows/" + workflow + "/editor-document";
    }

    private static JsonNode byId(JsonNode elements, String id) {
        for (JsonNode element : elements) {
            if (element.path("id").asText().equals(id)) {
                return element;
            }
        }
        throw new AssertionError("No element " + id);
    }

    /** A fixture as the API takes it: the whole drawing, each element's own fields gathered into its geometry. */
    private ObjectNode fixture(Path file) throws IOException {
        ObjectNode body = (ObjectNode) mapper.readTree(Files.readString(file));
        body.put("expectedVersion", 0);
        body.set("elements", apiElements(body.path("elements")));
        for (String holders : new String[] {"blocks", "layouts"}) {
            body.path(holders).forEach(holder -> ((ObjectNode) holder).set("elements", apiElements(holder.path("elements"))));
        }
        return body;
    }

    private ArrayNode apiElements(JsonNode elements) {
        ArrayNode converted = mapper.createArrayNode();
        for (JsonNode element : elements) {
            ObjectNode out = converted.addObject();
            ObjectNode geometry = mapper.createObjectNode();
            List<String> names = new ArrayList<>();
            element.fieldNames().forEachRemaining(names::add);
            for (String name : names) {
                (ELEMENT_FIELDS.contains(name) ? out : geometry).set(name, element.get(name));
            }
            out.set("geometry", geometry);
        }
        return converted;
    }
    private ResultActions call(String userId, MockHttpServletRequestBuilder request, Object body) throws Exception {
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(body));
        }
        return mockMvc.perform(request.header("Authorization", "Bearer " + jwtProvider.generateAccessToken(userId)));
    }

    private JsonNode data(String userId, MockHttpServletRequestBuilder request, Object body) throws Exception {
        var response = call(userId, request, body).andReturn().getResponse();
        JsonNode parsed = mapper.readTree(response.getContentAsString());
        assertThat(response.getStatus()).as(parsed.path("message").asText()).isEqualTo(200);
        return parsed.path("data");
    }
}
