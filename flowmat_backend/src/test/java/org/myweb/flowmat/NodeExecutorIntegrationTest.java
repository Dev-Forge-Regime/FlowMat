package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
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
import java.util.concurrent.atomic.AtomicInteger;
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
 * Node executors (docs/architecture/adr/ADR-082-node-executor-spi.md): the built-in data.transform runs a step of a
 * non-manufacturing flow, the graph branches on its output, failures carry their reason and are not retried when the
 * same input would fail again, a resend with the same requestId never runs the executor twice, and a call of unknown
 * outcome is looked up rather than sent again.
 */
@AutoConfigureMockMvc
@Import(NodeExecutorIntegrationTest.TestExecutors.class)
class NodeExecutorIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwtProvider;
    @Autowired private JdbcTemplate jdbcTemplate;
    @Autowired private ExternalExecutor external;

    private static final String VALIDATE = """
        {"inputSchema": {"type": "object", "properties": {"rows": {"type": "number"}, "source": {"type": "string"}},
                         "required": ["rows"]},
         "output": {"object": {"rows": {"from": "/attrs/rows"}, "source": {"from": "/attrs/source", "required": false},
                               "valid": {"literal": true}}},
         "checks": [{"rule": "attrs.rows > 0", "message": "The file has no rows."}]}
        """;

    @Test
    void aDataTransformRunsItsStepTheGraphBranchesOnItsOutputAndAFailureSaysWhy() throws Exception {
        String project = data(post("/projects"), Map.of("projectName", "Executor flow " + UUID.randomUUID(),
            "ownerId", DEMO_OWNER)).path("projectId").asText();
        String workflow = data(post("/workflows"), Map.of("projectId", project, "workflowName", "CSV check"))
            .path("workflowId").asText();
        String receive = process(workflow, "Receive file", null);
        String validate = process(workflow, "Validate", null);
        String choose = process(workflow, "Enough rows?", "exclusive");
        String store = process(workflow, "Store", null);
        String review = process(workflow, "Review", null);
        connect(workflow, receive, validate, Map.of("failurePolicy", "retry"));
        connect(workflow, validate, choose, Map.of());
        String toStore = connect(workflow, choose, store, Map.of("priority", 1, "conditionExpr", "attrs.rows >= 2"));
        connect(workflow, choose, review, Map.of("priority", 9, "defaultRoute", true));

        assertEquals("data.transform", data(get("/node-executors"), null).get(0).path("executorId").asText());
        JsonNode saved = data(put("/processes/" + validate + "/executor"), Map.of("executorId", "data.transform",
            "config", mapper.readTree(VALIDATE), "expectedVersion", 0));
        assertEquals(1, saved.path("version").asInt());
        assertEquals("1.0.0", saved.path("executorVersion").asText());
        refused(put("/processes/" + choose + "/executor"), Map.of("executorId", "data.transform",
            "config", mapper.readTree(VALIDATE), "expectedVersion", 0), 409, "Gateway processes cannot have an executor.");
        refused(put("/processes/" + store + "/executor"), Map.of("executorId", "data.transform",
            "config", Map.of("output", Map.of("from", "/attrs")), "expectedVersion", 0), 400,
            "config.output must build an object: {\"object\": {...}}.");

        String revision = data(post("/workflows/" + workflow + "/revisions"), null).path("workflowRevisionId").asText();
        JsonNode pinned = data(get("/workflows/" + workflow + "/revisions/" + revision), null)
            .path("snapshot").path("nodeExecutors");
        assertEquals(1, pinned.size());
        assertEquals(validate, pinned.get(0).path("processId").asText());
        assertEquals("1.0.0", pinned.get(0).path("executorVersion").asText());

        // 3 rows: the executor builds the output, the gateway sends it to Store.
        String runId = run(workflow, revision);
        String validateStep = reportReceived(runId, "{\"attrs\":{\"rows\":3,\"source\":\"in.csv\"}}");
        data(post("/flow-runs/" + runId + "/steps/" + validateStep + "/start"), null);
        refused(post("/flow-runs/" + runId + "/steps/" + validateStep + "/complete"),
            mapper.readTree("{\"outputSnapshot\":{\"attrs\":{\"rows\":3,\"valid\":true}}}"), 409,
            "An actual executor-bound step reports through its executor (ADR-082).");
        String requestId = UUID.randomUUID().toString();
        JsonNode call = data(post("/flow-runs/" + runId + "/steps/" + validateStep + "/executor-calls"),
            Map.of("requestId", requestId));
        assertEquals("SUCCEEDED", call.path("status").asText());
        assertEquals("1.0.0", call.path("executorVersion").asText());
        assertEquals(mapper.readTree("{\"attrs\":{\"rows\":3,\"source\":\"in.csv\",\"valid\":true}}"), call.path("output"));
        JsonNode steps = steps(runId);
        assertEquals(List.of(receive, validate, choose, store), nodes(steps));
        assertEquals("completed", steps.get(1).path("status").asText());
        assertEquals(toStore, steps.get(3).path("sourceConnectionId").asText());
        // The same requestId again is the same call; nothing runs twice.
        assertEquals(call.path("callId").asText(), data(post("/flow-runs/" + runId + "/steps/" + validateStep
            + "/executor-calls"), Map.of("requestId", requestId)).path("callId").asText());
        assertEquals(1, data(get("/flow-runs/" + runId + "/steps/" + validateStep + "/executor-calls"), null).size());

        // 1 row goes to Review by the gateway's default.
        String small = run(workflow, revision);
        String smallStep = reportReceived(small, "{\"attrs\":{\"rows\":1}}");
        execute(small, smallStep);
        assertEquals(review, nodes(steps(small)).get(3));

        // 0 rows fails the check, with its message; the connection's retry policy is not applied to it.
        String empty = run(workflow, revision);
        String emptyStep = reportReceived(empty, "{\"attrs\":{\"rows\":0}}");
        JsonNode failed = execute(empty, emptyStep);
        assertEquals("FAILED", failed.path("status").asText());
        assertEquals("CHECK_FAILED", failed.path("errorCode").asText());
        JsonNode emptySteps = steps(empty);
        assertEquals("failed", emptySteps.get(1).path("status").asText());
        assertEquals("The file has no rows.", emptySteps.get(1).path("errorMessage").asText());
        assertEquals(1, data(get("/flow-runs/" + empty + "/steps/" + emptyStep + "/attempts"), null).size());
        JsonNode emptyRun = data(get("/flow-runs/" + empty), null);
        assertEquals("failed", emptyRun.path("status").asText());

        // A value of the wrong type fails the input schema and names the field.
        String typo = run(workflow, revision);
        JsonNode invalid = execute(typo, reportReceived(typo, "{\"attrs\":{\"rows\":\"three\"}}"));
        assertEquals("INPUT_INVALID", invalid.path("errorCode").asText());
        assertEquals("Input attrs.rows must be number.", invalid.path("errorMessage").asText());

        List<String> manufacturing = new ArrayList<>();
        for (String table : List.of("item", "inventory", "inventory_transaction", "lot_master", "bom_header",
            "work_order", "production_run")) {
            Integer rows = jdbcTemplate.queryForObject("SELECT count(*) FROM " + table + " WHERE project_id = ?",
                Integer.class, project);
            if (rows != null && rows > 0) manufacturing.add(table + "=" + rows);
        }
        assertEquals(List.of(), manufacturing);
    }

    @Test
    void aCallOfUnknownOutcomeIsLookedUpNotSentAgainAndAcceptedWorkCanBeCancelled() throws Exception {
        String workflow = data(post("/workflows"), Map.of("projectId", DEMO_PROJECT,
            "workflowName", "External " + UUID.randomUUID())).path("workflowId").asText();
        String send = process(workflow, "Send", null);
        data(put("/processes/" + send + "/executor"), Map.of("executorId", ExternalExecutor.ID,
            "config", Map.of("mode", "unknown"), "expectedVersion", 0));
        String unknownRevision = data(post("/workflows/" + workflow + "/revisions"), null).path("workflowRevisionId").asText();

        String runId = run(workflow, unknownRevision);
        String stepId = steps(runId).get(0).path("stepId").asText();
        String requestId = UUID.randomUUID().toString();
        int before = external.sent.get();
        JsonNode unknown = data(post("/flow-runs/" + runId + "/steps/" + stepId + "/executor-calls"),
            Map.of("requestId", requestId));
        assertEquals("OUTCOME_UNKNOWN", unknown.path("status").asText());
        assertEquals("running", steps(runId).get(0).path("status").asText());
        // Another requestId would send again: refused while the first is unresolved.
        refused(post("/flow-runs/" + runId + "/steps/" + stepId + "/executor-calls"),
            Map.of("requestId", UUID.randomUUID().toString()), 409,
            "An earlier call of this step is pending, accepted or of unknown outcome; look it up with its requestId or cancel it.");
        // The same requestId looks it up; the executor found it done.
        JsonNode found = data(post("/flow-runs/" + runId + "/steps/" + stepId + "/executor-calls"),
            Map.of("requestId", requestId));
        assertEquals("SUCCEEDED", found.path("status").asText());
        assertEquals(unknown.path("callId").asText(), found.path("callId").asText());
        assertEquals(before + 1, external.sent.get());
        assertEquals("completed", steps(runId).get(0).path("status").asText());

        data(put("/processes/" + send + "/executor"), Map.of("executorId", ExternalExecutor.ID,
            "config", Map.of("mode", "accept"), "expectedVersion", 1));
        String acceptRevision = data(post("/workflows/" + workflow + "/revisions"), null).path("workflowRevisionId").asText();
        String accepted = run(workflow, acceptRevision);
        String acceptedStep = steps(accepted).get(0).path("stepId").asText();
        JsonNode job = data(post("/flow-runs/" + accepted + "/steps/" + acceptedStep + "/executor-calls"),
            Map.of("requestId", UUID.randomUUID().toString()));
        assertEquals("ACCEPTED", job.path("status").asText());
        assertEquals("job-1", job.path("jobId").asText());
        JsonNode cancelled = data(post("/flow-runs/" + accepted + "/steps/" + acceptedStep + "/executor-calls/"
            + job.path("callId").asText() + "/cancel"), null);
        assertEquals("CANCELLED", cancelled.path("status").asText());
        assertEquals("CANCELLED", steps(accepted).get(0).path("errorCode").asText());
        refused(post("/flow-runs/" + accepted + "/steps/" + acceptedStep + "/executor-calls/"
            + job.path("callId").asText() + "/cancel"), null, 409,
            "Only an accepted call or one of unknown outcome can be cancelled.");
    }

    /** An executor with external side effects, to drive the host through unknown and accepted outcomes. */
    static class ExternalExecutor implements NodeExecutor {
        static final String ID = "test.external";
        final AtomicInteger sent = new AtomicInteger();

        @Override
        public ExecutorDescriptor descriptor() {
            return new ExecutorDescriptor(ID, "0.1.0", ExecutorDescriptor.Kind.HTTP, ExecutorDescriptor.SideEffects.EXTERNAL,
                5, "Test external call");
        }

        @Override
        public void validateConfig(JsonNode config) {
        }

        @Override
        public ExecutorOutcome execute(ExecutorRequest request) {
            sent.incrementAndGet();
            return "accept".equals(request.config().path("mode").asText())
                ? new ExecutorOutcome.Accepted("job-1") : new ExecutorOutcome.Unknown("The answer was lost.");
        }

        @Override
        public ExecutorOutcome lookUp(ExecutorRequest request, String jobId) {
            ObjectNode output = new ObjectMapper().createObjectNode();
            output.putObject("attrs").put("sent", 1);
            return new ExecutorOutcome.Succeeded(output);
        }

        @Override
        public CancelOutcome cancel(ExecutorRequest request, String jobId) {
            return "job-1".equals(jobId) ? CancelOutcome.CANCELLED : CancelOutcome.NOT_CANCELLABLE;
        }
    }

    @TestConfiguration
    static class TestExecutors {
        @Bean
        ExternalExecutor externalExecutor() {
            return new ExternalExecutor();
        }
    }

    private String run(String workflow, String revision) throws Exception {
        return data(post("/flow-runs/graph"), Map.of("workflowId", workflow, "workflowRevisionId", revision,
            "runType", "actual")).path("flowRunId").asText();
    }

    /** Reports the manual first step with this output; answers the step of the node after it. */
    private String reportReceived(String runId, String output) throws Exception {
        String first = steps(runId).get(0).path("stepId").asText();
        data(post("/flow-runs/" + runId + "/steps/" + first + "/start"), null);
        data(post("/flow-runs/" + runId + "/steps/" + first + "/complete"),
            mapper.readTree("{\"outputSnapshot\":" + output + "}"));
        return steps(runId).get(1).path("stepId").asText();
    }

    private JsonNode execute(String runId, String stepId) throws Exception {
        return data(post("/flow-runs/" + runId + "/steps/" + stepId + "/executor-calls"),
            Map.of("requestId", UUID.randomUUID().toString()));
    }

    private String process(String workflow, String name, String nodeType) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("workflowId", workflow, "processName", name));
        if (nodeType != null) body.put("nodeType", nodeType);
        return data(post("/processes"), body).path("processId").asText();
    }

    private String connect(String workflow, String from, String to, Map<String, Object> extra) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("workflowId", workflow, "fromProcessId", from, "toProcessId", to));
        body.putAll(extra);
        return data(post("/process-connections"), body).path("connectionId").asText();
    }

    private JsonNode steps(String runId) throws Exception {
        return data(get("/flow-runs/" + runId + "/steps"), null);
    }

    private static List<String> nodes(JsonNode steps) {
        List<String> nodes = new ArrayList<>();
        steps.forEach(step -> nodes.add(step.path("nodeId").asText()));
        return nodes;
    }

    private void refused(MockHttpServletRequestBuilder request, Object body, int status, String message) throws Exception {
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(body));
        var result = mockMvc.perform(auth(request)).andExpect(status().is(status));
        if (message != null) result.andExpect(jsonPath("$.message").value(message));
    }

    private JsonNode data(MockHttpServletRequestBuilder request, Object body) throws Exception {
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(body));
        }
        return mapper.readTree(mockMvc.perform(auth(request)).andExpect(status().isOk())
            .andReturn().getResponse().getContentAsString()).path("data");
    }

    private MockHttpServletRequestBuilder auth(MockHttpServletRequestBuilder request) {
        return request.header("Authorization", "Bearer " + jwtProvider.generateAccessToken(DEMO_OWNER));
    }
}
