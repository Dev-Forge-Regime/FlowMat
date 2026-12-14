package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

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
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * Pack format 2 and the port list type (docs/architecture/adr/ADR-085-port-list-type.md): signal-processing 0.2.0 declares
 * the samples as a list of numbers on its ports and gives the same answers as 0.1.0 (SignalPackIntegrationTest), 0.1.0
 * stays on the server and keeps its version in a draft made from it, and a list schema the subset does not have is
 * refused.
 */
@AutoConfigureMockMvc
class SignalPackListIntegrationTest extends IntegrationTestSupport {
    private static final List<Integer> SQUARE_WAVE = List.of(0, 0, 0, 1, 1, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 1);
    private static final List<String> TYPES = List.of("read-signal", "smooth-signal", "decimate-signal", "detect-crossings");

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwtProvider;

    @Test
    void versionTwoDeclaresTheSamplesAsAListAndGivesTheSameAnswers() throws Exception {
        JsonNode signal = null;
        for (JsonNode pack : data(get("/domain-packs"), null)) {
            if ("signal-processing".equals(pack.path("packId").asText())) signal = pack;
        }
        assertEquals("0.2.0", signal.path("version").asText());
        assertEquals(2, signal.path("formatVersion").asInt());
        assertEquals(List.of("0.1.0", "0.2.0"), texts(signal.path("versions")));

        String workflow = flowOnlyWorkflow();
        List<JsonNode> nodes = new ArrayList<>();
        for (String type : TYPES) nodes.add(addNode(workflow, type, "0.2.0"));
        assertEquals("0.2.0", nodes.get(0).path("packVersion").asText());
        JsonNode samples = nodes.get(1).path("ports").get(0).path("schemaJson").path("properties").path("samples");
        assertEquals("array", samples.path("type").asText());
        assertEquals("number", samples.path("items").path("type").asText());
        connect(workflow, nodes);
        assertEquals(0, data(get("/workflows/" + workflow + "/validation"), null).path("errors").asInt());
        String revision = data(post("/workflows/" + workflow + "/revisions"), null).path("workflowRevisionId").asText();
        JsonNode pinned = data(get("/workflows/" + workflow + "/revisions/" + revision), null).path("snapshot")
            .path("domainPacks");
        assertEquals(1, pinned.size());
        assertEquals("0.2.0", pinned.get(0).path("version").asText());

        // Every step's output is checked against its list ports; the answers are 0.1.0's.
        String runId = data(post("/flow-runs/graph"), Map.of("workflowId", workflow, "workflowRevisionId", revision,
            "runType", "actual", "inputPayload", Map.of("attrs", Map.of("samples", SQUARE_WAVE, "sampleRateHz", 100))))
            .path("flowRunId").asText();
        for (int index = 0; index < 4; index++) {
            String stepId = data(get("/flow-runs/" + runId + "/steps"), null).get(index).path("stepId").asText();
            assertEquals("SUCCEEDED", data(post("/flow-runs/" + runId + "/steps/" + stepId + "/executor-calls"),
                Map.of("requestId", UUID.randomUUID().toString())).path("status").asText());
        }
        JsonNode steps = data(get("/flow-runs/" + runId + "/steps"), null);
        assertEquals(List.of("0.4", "0.8", "0.8", "0.4", "0.2", "0.6"),
            texts(steps.get(2).path("outputSnapshot").path("attrs").path("samples")));
        assertEquals(List.of("1", "5"), texts(steps.get(3).path("outputSnapshot").path("attrs").path("indices")));
        assertEquals(List.of("0.02", "0.1"), texts(steps.get(3).path("outputSnapshot").path("attrs").path("atSeconds")));
    }

    @Test
    void versionOneStaysAndAListSchemaOutsideTheSubsetIsRefused() throws Exception {
        String workflow = flowOnlyWorkflow();
        // Named or not, 0.1.0 is still carried, and its draft node keeps 0.1.0 when published beside 0.2.0's.
        JsonNode old = addNode(workflow, "read-signal", "0.1.0");
        assertEquals("0.1.0", old.path("packVersion").asText());
        assertEquals("0.1.0", addNode(workflow, "smooth-signal", null).path("packVersion").asText());
        mockMvc.perform(auth(json(post("/workflows/" + workflow + "/pack-nodes"),
                Map.of("packId", "signal-processing", "nodeTypeId", "read-signal", "packVersion", "9.9.9"))))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.message").value("Unknown packId signal-processing version 9.9.9."));

        String processId = old.path("process").path("processId").asText();
        Map<String, Object> port = new HashMap<>(Map.of("processId", processId, "direction", "output",
            "resourceType", "signal", "schemaJson", Map.of("type", "object",
                "properties", Map.of("rows", Map.of("type", "array", "items", Map.of("type", "array"))))));
        mockMvc.perform(auth(json(post("/process-ios"), port)))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.message").value("schemaJson.properties.rows.items.type must be string, number, or boolean."));
    }

    private String flowOnlyWorkflow() throws Exception {
        String project = data(post("/projects"), Map.of("projectName", "Signal list " + UUID.randomUUID(),
            "ownerId", DEMO_OWNER)).path("projectId").asText();
        data(put("/projects/" + project + "/edition"), Map.of("erp", false, "mes", false, "flow", true,
            "expectedVersion", 0));
        return data(post("/workflows"), Map.of("projectId", project, "workflowName", "Sensor list"))
            .path("workflowId").asText();
    }

    private JsonNode addNode(String workflow, String type, String version) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("packId", "signal-processing", "nodeTypeId", type));
        if (version != null) body.put("packVersion", version);
        return data(post("/workflows/" + workflow + "/pack-nodes"), body);
    }

    private void connect(String workflow, List<JsonNode> nodes) throws Exception {
        for (int index = 1; index < nodes.size(); index++) {
            data(post("/process-connections"), Map.of("workflowId", workflow,
                "fromProcessId", nodes.get(index - 1).path("process").path("processId").asText(),
                "toProcessId", nodes.get(index).path("process").path("processId").asText(),
                "fromIoId", port(nodes.get(index - 1), "output"), "toIoId", port(nodes.get(index), "input")));
        }
    }

    private static String port(JsonNode node, String direction) {
        for (JsonNode port : node.path("ports")) {
            if (direction.equals(port.path("direction").asText())) return port.path("processIoId").asText();
        }
        throw new AssertionError("No " + direction + " port on " + node);
    }

    private static List<String> texts(JsonNode values) {
        List<String> texts = new ArrayList<>();
        values.forEach(value -> texts.add(value.isNumber()
            ? value.decimalValue().stripTrailingZeros().toPlainString() : value.asText()));
        return texts;
    }

    private MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder request, Object body) throws Exception {
        return request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(body));
    }

    private JsonNode data(MockHttpServletRequestBuilder request, Object body) throws Exception {
        if (body != null) json(request, body);
        return mapper.readTree(mockMvc.perform(auth(request)).andExpect(status().isOk())
            .andReturn().getResponse().getContentAsString()).path("data");
    }

    private MockHttpServletRequestBuilder auth(MockHttpServletRequestBuilder request) {
        return request.header("Authorization", "Bearer " + jwtProvider.generateAccessToken(DEMO_OWNER));
    }
}
