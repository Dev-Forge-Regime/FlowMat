package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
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

/**
 * The second field, signal processing (ADR-079 decision 6), with the same engine and pack format as software-data: a
 * project with ERP and MES off reads a sampled signal, smooths it, thins it out and finds where it rises through 0.5,
 * all through the built-in {@code signal.transform}. The numbers are worked out by hand in the comments.
 */
@AutoConfigureMockMvc
class SignalPackIntegrationTest extends IntegrationTestSupport {
    private static final List<Integer> SQUARE_WAVE = List.of(0, 0, 0, 1, 1, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 1);

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwtProvider;
    @Autowired private JdbcTemplate jdbcTemplate;

    @Test
    void aSignalIsSmoothedThinnedAndItsCrossingsFoundInAFlowOnlyProject() throws Exception {
        List<String> packIds = new ArrayList<>();
        data(get("/domain-packs"), null).forEach(pack -> packIds.add(pack.path("packId").asText()));
        assertEquals(List.of("signal-processing", "software-data"), packIds);

        String project = data(post("/projects"), Map.of("projectName", "Signal flow " + UUID.randomUUID(),
            "ownerId", DEMO_OWNER)).path("projectId").asText();
        data(put("/projects/" + project + "/edition"), Map.of("erp", false, "mes", false, "flow", true,
            "expectedVersion", 0));
        String workflow = data(post("/workflows"), Map.of("projectId", project, "workflowName", "Sensor trace"))
            .path("workflowId").asText();
        List<JsonNode> nodes = new ArrayList<>();
        for (String type : List.of("read-signal", "smooth-signal", "decimate-signal", "detect-crossings")) {
            nodes.add(data(post("/workflows/" + workflow + "/pack-nodes"), Map.of("packId", "signal-processing",
                "nodeTypeId", type)));
        }
        assertEquals("signal.transform", nodes.get(1).path("executor").path("executorId").asText());
        for (int index = 1; index < nodes.size(); index++) {
            data(post("/process-connections"), Map.of("workflowId", workflow, "fromProcessId", id(nodes.get(index - 1)),
                "toProcessId", id(nodes.get(index)), "fromIoId", port(nodes.get(index - 1), "output"),
                "toIoId", port(nodes.get(index), "input")));
        }
        assertEquals(0, data(get("/workflows/" + workflow + "/validation"), null).path("errors").asInt());
        String revision = data(post("/workflows/" + workflow + "/revisions"), null).path("workflowRevisionId").asText();
        JsonNode pinned = data(get("/workflows/" + workflow + "/revisions/" + revision), null).path("snapshot")
            .path("domainPacks");
        assertEquals(1, pinned.size());
        assertEquals("signal-processing", pinned.get(0).path("packId").asText());
        assertEquals("0.1.0", pinned.get(0).path("version").asText());

        String runId = run(workflow, revision, SQUARE_WAVE);
        for (int index = 0; index < 4; index++) {
            assertEquals("SUCCEEDED", execute(runId, index).path("status").asText());
        }
        JsonNode steps = data(get("/flow-runs/" + runId + "/steps"), null);
        // Moving average of 5: the first full window is 0,0,0,1,1 = 0.4; 16 samples give 12.
        JsonNode smoothed = steps.get(1).path("outputSnapshot").path("attrs");
        assertEquals(List.of("0.4", "0.6", "0.8", "1", "0.8", "0.6", "0.4", "0.2", "0.2", "0.4", "0.6", "0.8"),
            texts(smoothed.path("samples")));
        assertEquals(12, smoothed.path("count").asInt());
        // Every 2nd: 0.4, 0.8, 0.8, 0.4, 0.2, 0.6 at 50 Hz.
        JsonNode decimated = steps.get(2).path("outputSnapshot").path("attrs");
        assertEquals(List.of("0.4", "0.8", "0.8", "0.4", "0.2", "0.6"), texts(decimated.path("samples")));
        assertEquals(List.of("50"), texts(mapper.createArrayNode().add(decimated.path("sampleRateHz"))));
        // Rising through 0.5 at index 1 (0.4 → 0.8) and 5 (0.2 → 0.6): 1/50 s and 5/50 s.
        JsonNode crossings = steps.get(3).path("outputSnapshot").path("attrs");
        assertEquals(2, crossings.path("crossings").asInt());
        assertEquals(List.of("1", "5"), texts(crossings.path("indices")));
        assertEquals(List.of("0.02", "0.1"), texts(crossings.path("atSeconds")));
        assertEquals("finished", data(post("/flow-runs/" + runId + "/finish"), Map.of()).path("status").asText());

        // Refused: 3 samples cannot fill a window of 5. The step fails with the reason and is not retried.
        String shortRun = run(workflow, revision, List.of(0, 1, 0));
        assertEquals("SUCCEEDED", execute(shortRun, 0).path("status").asText());
        JsonNode failed = execute(shortRun, 1);
        assertEquals("FAILED", failed.path("status").asText());
        assertEquals("INPUT_INVALID", failed.path("errorCode").asText());
        JsonNode shortSteps = data(get("/flow-runs/" + shortRun + "/steps"), null);
        assertEquals("failed", shortSteps.get(1).path("status").asText());
        assertEquals("The signal has 3 samples, fewer than the window of 5.", shortSteps.get(1).path("errorMessage").asText());
        assertEquals("failed", data(get("/flow-runs/" + shortRun), null).path("status").asText());

        List<String> manufacturing = new ArrayList<>();
        for (String table : List.of("item", "inventory", "inventory_transaction", "lot_master", "bom_header",
            "work_order", "production_run")) {
            Integer rows = jdbcTemplate.queryForObject("SELECT count(*) FROM " + table + " WHERE project_id = ?",
                Integer.class, project);
            if (rows != null && rows > 0) manufacturing.add(table + "=" + rows);
        }
        assertEquals(List.of(), manufacturing);
    }

    /** ADR-096: a pack node's settings change in the draft; what was published and the pack's pin do not. */
    @Test
    void aPackNodesWindowChangesTheNextRevisionsAnswerAndNotThePublishedOne() throws Exception {
        String project = data(post("/projects"), Map.of("projectName", "Signal settings " + UUID.randomUUID(),
            "ownerId", DEMO_OWNER)).path("projectId").asText();
        data(put("/projects/" + project + "/edition"), Map.of("erp", false, "mes", false, "flow", true,
            "expectedVersion", 0));
        String workflow = data(post("/workflows"), Map.of("projectId", project, "workflowName", "Smoothing"))
            .path("workflowId").asText();
        JsonNode read = data(post("/workflows/" + workflow + "/pack-nodes"), Map.of("packId", "signal-processing",
            "nodeTypeId", "read-signal"));
        JsonNode smooth = data(post("/workflows/" + workflow + "/pack-nodes"), Map.of("packId", "signal-processing",
            "nodeTypeId", "smooth-signal"));
        data(post("/process-connections"), Map.of("workflowId", workflow, "fromProcessId", id(read),
            "fromIoId", port(read, "output"), "toProcessId", id(smooth), "toIoId", port(smooth, "input")));
        String before = data(post("/workflows/" + workflow + "/revisions"), null).path("workflowRevisionId").asText();

        String path = "/processes/" + id(smooth) + "/executor";
        JsonNode executor = data(get(path), null);
        assertEquals(5, executor.path("packDefault").path("config").path("window").asInt());
        assertEquals("smooth-signal", executor.path("packDefault").path("nodeTypeId").asText());
        JsonNode changed = data(put(path), Map.of("executorId", "signal.transform",
            "config", Map.of("operation", "moving-average", "window", 3),
            "expectedVersion", executor.path("version").asLong()));
        assertEquals(3, changed.path("config").path("window").asInt());
        assertEquals(5, changed.path("packDefault").path("config").path("window").asInt());

        String after = data(post("/workflows/" + workflow + "/revisions"), null).path("workflowRevisionId").asText();
        assertEquals("signal-processing", data(get("/workflows/" + workflow + "/revisions/" + after), null)
            .path("snapshot").path("domainPacks").get(0).path("packId").asText());
        assertEquals(12, smoothedCount(workflow, before));
        assertEquals(14, smoothedCount(workflow, after));

        boolean signal = false;
        for (JsonNode descriptor : data(get("/node-executors"), null)) {
            if (!"signal.transform".equals(descriptor.path("executorId").asText())) continue;
            signal = true;
            assertEquals("window", descriptor.path("settings").get(1).path("name").asText());
            assertEquals(1000, descriptor.path("settings").get(1).path("max").asInt());
        }
        assertEquals(true, signal);
    }

    private int smoothedCount(String workflow, String revision) throws Exception {
        String runId = run(workflow, revision, SQUARE_WAVE);
        execute(runId, 0);
        execute(runId, 1);
        return data(get("/flow-runs/" + runId + "/steps"), null).get(1).path("outputSnapshot").path("attrs")
            .path("count").asInt();
    }

    private String run(String workflow, String revision, List<Integer> samples) throws Exception {
        return data(post("/flow-runs/graph"), Map.of("workflowId", workflow, "workflowRevisionId", revision,
            "runType", "actual", "inputPayload", Map.of("attrs", Map.of("samples", samples, "sampleRateHz", 100))))
            .path("flowRunId").asText();
    }

    private JsonNode execute(String runId, int index) throws Exception {
        String stepId = data(get("/flow-runs/" + runId + "/steps"), null).get(index).path("stepId").asText();
        return data(post("/flow-runs/" + runId + "/steps/" + stepId + "/executor-calls"),
            Map.of("requestId", UUID.randomUUID().toString()));
    }

    private static List<String> texts(JsonNode values) {
        List<String> texts = new ArrayList<>();
        values.forEach(value -> texts.add(value.decimalValue().stripTrailingZeros().toPlainString()));
        return texts;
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

    private JsonNode data(MockHttpServletRequestBuilder request, Object body) throws Exception {
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(body));
        return mapper.readTree(mockMvc.perform(auth(request)).andExpect(status().isOk())
            .andReturn().getResponse().getContentAsString()).path("data");
    }

    private MockHttpServletRequestBuilder auth(MockHttpServletRequestBuilder request) {
        return request.header("Authorization", "Bearer " + jwtProvider.generateAccessToken(DEMO_OWNER));
    }
}
