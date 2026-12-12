package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.dataformat.yaml.YAMLMapper;
import java.nio.charset.StandardCharsets;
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
 * A run's result as a file (docs/domain/run-result-export.md): what each step took and gave, why the run failed, and
 * what reproduces it, as JSON and as YAML, for a flow made from the software and data pack in a project with ERP and MES off.
 */
@AutoConfigureMockMvc
class RunResultExportIntegrationTest extends IntegrationTestSupport {
    private static final YAMLMapper YAML = new YAMLMapper();

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwtProvider;

    @Test
    void aFinishedAndAFailedRunExportTheirStepsTheReasonAndWhatReproducesThem() throws Exception {
        String project = data(post("/projects"), Map.of("projectName", "Export " + UUID.randomUUID(),
            "ownerId", DEMO_OWNER)).path("projectId").asText();
        data(put("/projects/" + project + "/edition"), Map.of("erp", false, "mes", false, "flow", true,
            "expectedVersion", 0));
        String workflow = data(post("/workflows"), Map.of("projectId", project, "workflowName", "Batch import"))
            .path("workflowId").asText();
        JsonNode read = node(workflow, "read-batch");
        JsonNode check = node(workflow, "check-batch");
        JsonNode store = node(workflow, "store-dataset");
        connect(workflow, read, check);
        connect(workflow, check, store);
        String revision = data(post("/workflows/" + workflow + "/revisions"), null).path("workflowRevisionId").asText();

        String done = runThrough(workflow, revision, 3, 3);
        data(post("/flow-runs/" + done + "/finish"), Map.of());
        JsonNode result = data(get("/flow-runs/" + done + "/result"), null);
        assertEquals("flowmat.run-result", result.path("format").asText());
        assertEquals(1, result.path("formatVersion").asInt());
        assertTrue(result.hasNonNull("generatedAt"));
        JsonNode reproduction = result.path("reproduction");
        assertEquals(done, reproduction.path("flowRunId").asText());
        assertEquals(revision, reproduction.path("workflowRevisionId").asText());
        assertEquals(1, reproduction.path("revisionNo").asInt());
        assertEquals("software-data", reproduction.path("domainPacks").get(0).path("packId").asText());
        assertEquals("0.1.0", reproduction.path("domainPacks").get(0).path("version").asText());
        assertEquals(3, reproduction.path("executors").size());
        assertEquals("1.0.0", reproduction.path("executors").get(0).path("executorVersion").asText());
        assertEquals("finished", result.path("run").path("status").asText());
        JsonNode steps = result.path("steps");
        assertEquals(List.of("Read batch", "Check batch", "Store dataset"), names(steps));
        assertEquals(3, steps.get(2).path("output").path("attrs").path("stored").asInt());
        assertEquals("SUCCEEDED", steps.get(2).path("executorCall").path("status").asText());
        assertTrue(result.path("failure").isNull());

        // YAML: the same document, as a file. Read back, it is the JSON form's tree but for when it was made.
        var yamlResponse = mockMvc.perform(auth(get("/flow-runs/" + done + "/result").param("format", "yaml")))
            .andExpect(status().isOk()).andReturn().getResponse();
        assertTrue(yamlResponse.getContentType().startsWith("application/yaml"), yamlResponse.getContentType());
        assertEquals("attachment; filename=\"flow-run-" + done + ".yaml\"",
            yamlResponse.getHeader("Content-Disposition"));
        assertEquals(withoutTime(result), withoutTime(YAML.readTree(yamlResponse.getContentAsString(StandardCharsets.UTF_8))));

        // The published definition, as JSON and as YAML, with the same reproduction information.
        JsonNode definition = data(get("/workflows/" + workflow + "/revisions/" + revision + "/definition"), null);
        assertEquals("flowmat.workflow-definition", definition.path("format").asText());
        assertEquals(1, definition.path("formatVersion").asInt());
        assertEquals(reproduction.path("domainPacks"), definition.path("reproduction").path("domainPacks"));
        assertEquals(reproduction.path("executors"), definition.path("reproduction").path("executors"));
        assertEquals(3, definition.path("definition").path("processes").size());
        String definitionYaml = mockMvc.perform(auth(get("/workflows/" + workflow + "/revisions/" + revision + "/definition")
                .param("format", "yaml"))).andExpect(status().isOk())
            .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        assertEquals(withoutTime(definition), withoutTime(YAML.readTree(definitionYaml)));

        // An empty batch: the check fails, and the file says where and why.
        String empty = runThrough(workflow, revision, 0, 2);
        JsonNode failedResult = data(get("/flow-runs/" + empty + "/result"), null);
        assertEquals("failed", failedResult.path("run").path("status").asText());
        JsonNode failure = failedResult.path("failure");
        assertEquals("CHECK_FAILED", failure.path("errorCode").asText());
        assertEquals("The batch has no rows.", failure.path("errorMessage").asText());
        assertEquals("Check batch", failure.path("nodeName").asText());
        assertEquals("failed", failedResult.path("steps").get(1).path("status").asText());

        mockMvc.perform(auth(get("/flow-runs/no-such-run/result"))).andExpect(status().isNotFound());
        mockMvc.perform(auth(get("/flow-runs/no-such-run/result").param("format", "yaml"))).andExpect(status().isNotFound());
    }

    private static JsonNode withoutTime(JsonNode document) {
        ObjectNode copy = document.deepCopy();
        copy.remove("generatedAt");
        return copy;
    }

    /** Starts a run with this many rows and runs its first {@code stepsToRun} steps through their executors. */
    private String runThrough(String workflow, String revision, int rows, int stepsToRun) throws Exception {
        String runId = data(post("/flow-runs/graph"), Map.of("workflowId", workflow, "workflowRevisionId", revision,
            "runType", "actual", "inputPayload", Map.of("attrs", Map.of("rows", rows, "source", "in.csv"))))
            .path("flowRunId").asText();
        for (int index = 0; index < stepsToRun; index++) {
            String stepId = steps(runId).get(index).path("stepId").asText();
            data(post("/flow-runs/" + runId + "/steps/" + stepId + "/executor-calls"),
                Map.of("requestId", UUID.randomUUID().toString()));
        }
        return runId;
    }

    private static List<String> names(JsonNode steps) {
        List<String> names = new ArrayList<>();
        steps.forEach(step -> names.add(step.path("nodeName").asText()));
        return names;
    }

    private JsonNode node(String workflow, String nodeTypeId) throws Exception {
        return data(post("/workflows/" + workflow + "/pack-nodes"), Map.of("packId", "software-data",
            "nodeTypeId", nodeTypeId));
    }

    private void connect(String workflow, JsonNode from, JsonNode to) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("workflowId", workflow, "fromProcessId", id(from),
            "toProcessId", id(to), "fromIoId", port(from, "output"), "toIoId", port(to, "input")));
        data(post("/process-connections"), body);
    }

    private static String port(JsonNode node, String direction) {
        for (JsonNode port : node.path("ports")) {
            if (direction.equals(port.path("direction").asText())) return port.path("processIoId").asText();
        }
        throw new AssertionError("No " + direction + " port on " + node);
    }

    private static String id(JsonNode node) {
        return node.path("process").path("processId").asText();
    }

    private JsonNode steps(String runId) throws Exception {
        return data(get("/flow-runs/" + runId + "/steps"), null);
    }

    private JsonNode data(MockHttpServletRequestBuilder request, Object body) throws Exception {
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(body));
        return mapper.readTree(mockMvc.perform(auth(request)).andExpect(status().isOk())
            .andReturn().getResponse().getContentAsString()).path("data");
    }

    private MockHttpServletRequestBuilder auth(MockHttpServletRequestBuilder request) {
        return request.header("Authorization", "Bearer " + jwtProvider.generateAccessToken(DEMO_OWNER));
    }
}
