package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorDescriptor;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorOutcome;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorRequest;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.NodeExecutor;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * Loops through nodes with executors (docs/architecture/adr/ADR-086-executor-flow-loops.md): each pass is a new step with
 * its own call and requestId, the graph leaves the loop on an executor's output, the revision's limit stops it and is
 * reported, a call of unknown outcome holds the loop, and a node with an external effect on a loop is warned about.
 */
@AutoConfigureMockMvc
@Import(ExecutorLoopIntegrationTest.TestExecutors.class)
class ExecutorLoopIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwtProvider;
    @Autowired private JdbcTemplate jdbcTemplate;

    /** Each pass makes what comes next the current answer, so "ready" is what the input said for that pass. */
    private static final String ADVANCE = """
        {"output": {"object": {"ready": {"from": "/attrs/next"}, "next": {"from": "/attrs/later"},
                               "later": {"from": "/attrs/last"}, "last": {"from": "/attrs/last"}}}}
        """;
    private static final String KEEP = """
        {"output": {"object": {"ready": {"from": "/attrs/ready"}, "next": {"from": "/attrs/next"},
                               "later": {"from": "/attrs/later"}, "last": {"from": "/attrs/last"}}}}
        """;
    private static final String READY_ON_THE_THIRD = "{\"attrs\":{\"next\":false,\"later\":false,\"last\":true}}";
    private static final String NEVER_READY = "{\"attrs\":{\"next\":false,\"later\":false,\"last\":false}}";

    @Test
    void theLoopIsLeftOnTheExecutorsOutputAndEachPassTakesItsOwnRequestId() throws Exception {
        Loop loop = transformLoop();
        JsonNode snapshot = data(get("/workflows/" + loop.workflow + "/revisions/" + loop.revision), null).path("snapshot");
        assertEquals(10, snapshot.path("loopPasses").asInt());

        String runId = start(loop, READY_ON_THE_THIRD);
        String firstPass = planned(runId, loop.convert);
        String requestId = UUID.randomUUID().toString();
        String callId = call(runId, firstPass, requestId).path("callId").asText();
        // The same pass again is the same call.
        assertEquals(callId, call(runId, firstPass, requestId).path("callId").asText());
        call(runId, planned(runId, loop.check), UUID.randomUUID().toString());

        // The next pass is another step: the earlier key is refused and leaves the step as it was.
        String secondPass = planned(runId, loop.convert);
        refused(post("/flow-runs/" + runId + "/steps/" + secondPass + "/executor-calls"), Map.of("requestId", requestId), 409,
            "requestId " + requestId + " was used by an earlier pass of " + loop.convert + "; send a new one for this pass.");
        assertEquals(secondPass, planned(runId, loop.convert));
        assertEquals(0, data(get("/flow-runs/" + runId + "/steps/" + secondPass + "/executor-calls"), null).size());

        runLoop(runId, loop);
        assertEquals(3, stepsOf(runId, loop.convert).size());
        assertEquals(3, stepsOf(runId, loop.check).size());
        assertEquals(3, calls(runId, loop.convert));
        assertEquals(3, calls(runId, loop.check));
        report(runId, planned(runId, loop.done), "{}");
        assertEquals("finished", data(post("/flow-runs/" + runId + "/finish"), Map.of()).path("status").asText());
        JsonNode run = data(get("/flow-runs/" + runId), null);
        assertEquals("finished", run.path("status").asText());
        assertFalse(run.path("loopLimitReached").asBoolean(true));
        assertEquals(0, run.path("loopLimitNodeIds").size());
        JsonNode exported = data(get("/flow-runs/" + runId + "/result"), null).path("run");
        assertFalse(exported.path("loopLimitReached").asBoolean(true));
        assertEquals(0, exported.path("loopLimitNodes").size());
    }

    @Test
    void theRevisionsLimitStopsALoopThatNeverConvergesAndTheRunSaysSo() throws Exception {
        Loop loop = transformLoop();
        assertLimited(loop, 10);
        // Another limit pinned is the one the run keeps, and a revision from before the pin runs as it did.
        jdbcTemplate.update("UPDATE workflow_revision SET snapshot_json = jsonb_set(snapshot_json::jsonb, '{loopPasses}', '3')"
            + " WHERE workflow_revision_id = ?", loop.revision);
        assertLimited(loop, 3);
        jdbcTemplate.update("UPDATE workflow_revision SET snapshot_json = snapshot_json::jsonb - 'loopPasses'"
            + " WHERE workflow_revision_id = ?", loop.revision);
        assertLimited(loop, 10);
    }

    @Test
    void aCallOfUnknownOutcomeHoldsTheLoopUntilItIsLookedUp() throws Exception {
        String workflow = workflow();
        String receive = process(workflow, "Receive", null);
        String ask = process(workflow, "Ask the device", null);
        String gate = process(workflow, "Ready?", "exclusive");
        String done = process(workflow, "Done", null);
        connect(workflow, receive, ask, Map.of());
        connect(workflow, ask, gate, Map.of());
        connect(workflow, gate, done, Map.of("priority", 1, "conditionExpr", "attrs.ready = true"));
        connect(workflow, gate, ask, Map.of("priority", 9, "defaultRoute", true));
        executor(ask, SecondCallLost.ID, "{}");

        Loop loop = new Loop(workflow, publish(workflow), ask, ask, done);
        String runId = start(loop, "{}");
        assertEquals("SUCCEEDED", call(runId, planned(runId, ask), UUID.randomUUID().toString()).path("status").asText());
        String second = planned(runId, ask);
        String requestId = UUID.randomUUID().toString();
        assertEquals("OUTCOME_UNKNOWN", call(runId, second, requestId).path("status").asText());
        assertEquals(2, stepsOf(runId, ask).size());
        assertEquals("running", stepsOf(runId, ask).get(1).path("status").asText());
        // Looked up with the same requestId it is done, and only then does the next pass start.
        assertEquals("SUCCEEDED", call(runId, second, requestId).path("status").asText());
        assertEquals(3, stepsOf(runId, ask).size());
        assertEquals("planned", stepsOf(runId, ask).get(2).path("status").asText());
    }

    @Test
    void aNodeWithAnExternalEffectIsWarnedAboutOnlyOnALoop() throws Exception {
        String workflow = workflow();
        String receive = process(workflow, "Receive", null);
        String notify = process(workflow, "Notify", null);
        String gate = process(workflow, "Again?", "exclusive");
        String after = process(workflow, "Notify the end", null);
        connect(workflow, receive, notify, Map.of());
        connect(workflow, notify, gate, Map.of());
        connect(workflow, gate, after, Map.of("priority", 1, "conditionExpr", "attrs.status = 200"));
        String webhook = "{\"profileVersionId\":\"" + UUID.randomUUID() + "\",\"operationId\":\"notify\",\"idempotent\":false}";
        executor(notify, "webhook.post", webhook);
        executor(after, "webhook.post", webhook);
        assertEquals(List.of(), warned(workflow));

        connect(workflow, gate, notify, Map.of("priority", 9, "defaultRoute", true));
        List<JsonNode> warnings = warned(workflow);
        assertEquals(1, warnings.size());
        assertEquals("warning", warnings.get(0).path("severity").asText());
        assertEquals(notify, warnings.get(0).path("processId").asText());
        assertEquals(notify + " has an external effect and is on a loop; each pass repeats it, up to 10 times.",
            warnings.get(0).path("message").asText());
        // A warning does not stop publishing, and one without an external effect gives none.
        publish(workflow);
        assertEquals(List.of(), warned(transformLoop().workflow));
    }

    private void assertLimited(Loop loop, int passes) throws Exception {
        String runId = start(loop, NEVER_READY);
        runLoop(runId, loop);
        assertEquals(passes, stepsOf(runId, loop.convert).size());
        assertEquals(passes, stepsOf(runId, loop.check).size());
        // The limit is a routing rule, not a failure: the run can finish.
        assertEquals("finished", data(post("/flow-runs/" + runId + "/finish"), Map.of()).path("status").asText());
        JsonNode run = data(get("/flow-runs/" + runId), null);
        assertEquals("finished", run.path("status").asText());
        assertTrue(run.path("loopLimitReached").asBoolean());
        assertEquals(mapper.valueToTree(List.of(loop.convert)), run.path("loopLimitNodeIds"));
        assertEquals(1, jdbcTemplate.queryForObject("SELECT count(*) FROM flow_run_event WHERE flow_run_id = ?"
            + " AND event_type = 'connection_filtered' AND payload_json ->> 'reason' = 'loop_limit'", Integer.class, runId));
        for (JsonNode listed : data(get("/flow-runs?workflowId=" + loop.workflow), null)) {
            if (runId.equals(listed.path("flowRunId").asText())) assertTrue(listed.path("loopLimitReached").asBoolean());
        }
        JsonNode exported = data(get("/flow-runs/" + runId + "/result"), null).path("run");
        assertTrue(exported.path("loopLimitReached").asBoolean());
        assertEquals(loop.convert, exported.path("loopLimitNodes").get(0).path("nodeId").asText());
        assertEquals("Convert", exported.path("loopLimitNodes").get(0).path("nodeName").asText());
    }

    private record Loop(String workflow, String revision, String convert, String check, String done) { }

    /** Receive, then Convert and Check until attrs.ready, then Done. */
    private Loop transformLoop() throws Exception {
        String workflow = workflow();
        String receive = process(workflow, "Receive", null);
        String convert = process(workflow, "Convert", null);
        String check = process(workflow, "Check", null);
        String gate = process(workflow, "Ready?", "exclusive");
        String done = process(workflow, "Done", null);
        connect(workflow, receive, convert, Map.of());
        connect(workflow, convert, check, Map.of());
        connect(workflow, check, gate, Map.of());
        connect(workflow, gate, done, Map.of("priority", 1, "conditionExpr", "attrs.ready = true"));
        connect(workflow, gate, convert, Map.of("priority", 9, "defaultRoute", true));
        executor(convert, "data.transform", ADVANCE);
        executor(check, "data.transform", KEEP);
        return new Loop(workflow, publish(workflow), convert, check, done);
    }

    /** Runs every planned Convert and Check step until none is left. */
    private void runLoop(String runId, Loop loop) throws Exception {
        for (int calls = 0; calls < 50; calls++) {
            String next = planned(runId, loop.convert);
            if (next == null) next = planned(runId, loop.check);
            if (next == null) return;
            assertEquals("SUCCEEDED", call(runId, next, UUID.randomUUID().toString()).path("status").asText());
        }
        throw new AssertionError("The loop did not stop.");
    }

    private String start(Loop loop, String output) throws Exception {
        String runId = data(post("/flow-runs/graph"), Map.of("workflowId", loop.workflow, "workflowRevisionId", loop.revision,
            "runType", "actual")).path("flowRunId").asText();
        report(runId, steps(runId).get(0).path("stepId").asText(), output);
        return runId;
    }

    private void report(String runId, String stepId, String output) throws Exception {
        data(post("/flow-runs/" + runId + "/steps/" + stepId + "/start"), null);
        data(post("/flow-runs/" + runId + "/steps/" + stepId + "/complete"),
            mapper.readTree("{\"outputSnapshot\":" + output + "}"));
    }

    private JsonNode call(String runId, String stepId, String requestId) throws Exception {
        return data(post("/flow-runs/" + runId + "/steps/" + stepId + "/executor-calls"), Map.of("requestId", requestId));
    }

    private int calls(String runId, String nodeId) throws Exception {
        int calls = 0;
        for (JsonNode step : stepsOf(runId, nodeId)) {
            calls += data(get("/flow-runs/" + runId + "/steps/" + step.path("stepId").asText() + "/executor-calls"), null).size();
        }
        return calls;
    }

    private JsonNode steps(String runId) throws Exception {
        return data(get("/flow-runs/" + runId + "/steps"), null);
    }

    private List<JsonNode> stepsOf(String runId, String nodeId) throws Exception {
        List<JsonNode> found = new ArrayList<>();
        for (JsonNode step : steps(runId)) if (nodeId.equals(step.path("nodeId").asText())) found.add(step);
        return found;
    }

    /** The node's planned step, null when it has none. */
    private String planned(String runId, String nodeId) throws Exception {
        for (JsonNode step : stepsOf(runId, nodeId)) {
            if ("planned".equals(step.path("status").asText())) return step.path("stepId").asText();
        }
        return null;
    }

    private List<JsonNode> warned(String workflow) throws Exception {
        List<JsonNode> found = new ArrayList<>();
        for (JsonNode issue : data(get("/workflows/" + workflow + "/validation"), null).path("issues")) {
            if ("EXTERNAL_ON_LOOP".equals(issue.path("code").asText())) found.add(issue);
        }
        return found;
    }

    private String workflow() throws Exception {
        return data(post("/workflows"), Map.of("projectId", DEMO_PROJECT, "workflowName", "Loop " + UUID.randomUUID()))
            .path("workflowId").asText();
    }

    private String publish(String workflow) throws Exception {
        return data(post("/workflows/" + workflow + "/revisions"), null).path("workflowRevisionId").asText();
    }

    private void executor(String process, String executorId, String config) throws Exception {
        data(put("/processes/" + process + "/executor"), Map.of("executorId", executorId,
            "config", mapper.readTree(config), "expectedVersion", 0));
    }

    private String process(String workflow, String name, String nodeType) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("workflowId", workflow, "processName", name));
        if (nodeType != null) body.put("nodeType", nodeType);
        return data(post("/processes"), body).path("processId").asText();
    }

    private void connect(String workflow, String from, String to, Map<String, Object> extra) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("workflowId", workflow, "fromProcessId", from, "toProcessId", to));
        body.putAll(extra);
        data(post("/process-connections"), body);
    }

    private void refused(MockHttpServletRequestBuilder request, Object body, int status, String message) throws Exception {
        request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(body));
        mockMvc.perform(auth(request)).andExpect(status().is(status)).andExpect(jsonPath("$.message").value(message));
    }

    private JsonNode data(MockHttpServletRequestBuilder request, Object body) throws Exception {
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(body));
        return mapper.readTree(mockMvc.perform(auth(request)).andExpect(status().isOk())
            .andReturn().getResponse().getContentAsString()).path("data");
    }

    private MockHttpServletRequestBuilder auth(MockHttpServletRequestBuilder request) {
        return request.header("Authorization", "Bearer " + jwtProvider.generateAccessToken(DEMO_OWNER));
    }

    /** An external executor that never says ready; the answer to a run's second call is lost and found on looking it up. */
    static class SecondCallLost implements NodeExecutor {
        static final String ID = "test.second-lost";
        private final Map<String, Integer> sent = new ConcurrentHashMap<>();

        @Override
        public ExecutorDescriptor descriptor() {
            return new ExecutorDescriptor(ID, "0.1.0", ExecutorDescriptor.Kind.HTTP, ExecutorDescriptor.SideEffects.EXTERNAL,
                5, "Second call lost");
        }

        @Override
        public void validateConfig(JsonNode config) {
        }

        @Override
        public ExecutorOutcome execute(ExecutorRequest request) {
            return sent.merge(request.flowRunId(), 1, Integer::sum) == 2
                ? new ExecutorOutcome.Unknown("The answer was lost.") : notReady();
        }

        @Override
        public ExecutorOutcome lookUp(ExecutorRequest request, String jobId) {
            return notReady();
        }

        @Override
        public CancelOutcome cancel(ExecutorRequest request, String jobId) {
            return CancelOutcome.NOT_CANCELLABLE;
        }

        private static ExecutorOutcome notReady() {
            ObjectNode output = new ObjectMapper().createObjectNode();
            output.putObject("attrs").put("ready", false);
            return new ExecutorOutcome.Succeeded(output);
        }
    }

    @TestConfiguration
    static class TestExecutors {
        @Bean
        SecondCallLost secondCallLost() {
            return new SecondCallLost();
        }
    }
}
