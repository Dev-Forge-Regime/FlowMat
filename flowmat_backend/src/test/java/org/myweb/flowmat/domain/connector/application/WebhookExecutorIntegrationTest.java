package org.myweb.flowmat.domain.connector.application;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.IntegrationTestSupport;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * The webhook executor (docs/architecture/adr/ADR-084-webhook-executor.md) against a local HTTP server, through the real
 * connector gateway and transport. Loopback is always refused by the address policy, so only the policy bean is replaced
 * here, as in the other connector integration tests; that the real policy refuses it is checked below too.
 */
@AutoConfigureMockMvc
class WebhookExecutorIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwtProvider;
    @Autowired private ConnectorHttpProperties properties;
    @MockitoBean private ConnectorTargetPolicy targets;

    private HttpServer server;
    private String origin;
    private final List<Received> received = new CopyOnWriteArrayList<>();
    private final AtomicReference<Answer> answer = new AtomicReference<>();

    private record Received(String path, String idempotencyKey, JsonNode body) { }

    private record Answer(int status, String body, long delayMillis, String location) { }

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/", exchange -> {
            byte[] bytes = exchange.getRequestBody().readAllBytes();
            received.add(new Received(exchange.getRequestURI().getPath(),
                exchange.getRequestHeaders().getFirst("Idempotency-Key"),
                bytes.length == 0 ? null : mapper.readTree(bytes)));
            Answer reply = answer.get();
            try {
                Thread.sleep(reply.delayMillis());
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
            }
            byte[] out = reply.body().getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            if (reply.location() != null) exchange.getResponseHeaders().set("Location", reply.location());
            exchange.sendResponseHeaders(reply.status(), out.length == 0 ? -1 : out.length);
            if (out.length > 0) exchange.getResponseBody().write(out);
            exchange.close();
        });
        server.setExecutor(java.util.concurrent.Executors.newCachedThreadPool());
        server.start();
        origin = "http://127.0.0.1:" + server.getAddress().getPort();
        answer.set(new Answer(200, "{\"accepted\":true}", 0, null));

        reset(targets);
        when(targets.normalizeOrigin(any())).thenAnswer(call -> call.getArgument(0));
        when(targets.target(any(), any(), any(), any()))
            .thenAnswer(call -> URI.create(call.getArgument(1, String.class) + call.getArgument(2, String.class)));
        when(targets.validateAddresses(any(), any())).thenAnswer(call -> call.getArgument(1));
        properties.setEnabled(true);
    }

    @AfterEach
    void stop() {
        properties.setEnabled(false);
        server.stop(0);
    }

    @Test
    void aWebhookPostsTheStepInputWithItsKeyAndUnknownOutcomesAreNotSentAgain() throws Exception {
        String project = data(post("/projects"), Map.of("projectName", "Webhook " + UUID.randomUUID(), "ownerId", DEMO_OWNER))
            .path("projectId").asText();
        String profileVersion = profile(project);
        String plain = workflowWithWebhook(project, profileVersion, false);

        // Sent: the body names the call and carries the step's input; the key is the call's requestId.
        String requestId = UUID.randomUUID().toString();
        JsonNode call = call(run(plain), requestId);
        assertEquals("SUCCEEDED", call.path("status").asText(), call.toString());
        assertEquals(200, call.path("output").path("attrs").path("status").asInt());
        assertTrue(call.path("output").path("attrs").path("response").path("accepted").asBoolean());
        assertEquals(1, received.size());
        Received first = received.get(0);
        assertEquals("/hooks/flow", first.path());
        assertEquals(requestId, first.idempotencyKey());
        assertEquals(requestId, first.body().path("requestId").asText());
        assertEquals(7, first.body().path("input").path("orderNo").asInt());

        // Off: the executor list says why before a run, and nothing is sent.
        assertTrue(webhookDescriptor().path("unavailableReason").isNull());
        properties.setEnabled(false);
        assertEquals("Webhooks are turned off on this server.", webhookDescriptor().path("unavailableReason").asText());
        JsonNode off = call(run(plain), UUID.randomUUID().toString());
        assertEquals("FAILED", off.path("status").asText());
        assertEquals("WEBHOOK_DISABLED", off.path("errorCode").asText());
        properties.setEnabled(true);
        assertEquals(1, received.size());

        // A profile of another project is refused before anything is sent.
        String elsewhere = workflowWithWebhook(project, profile(DEMO_PROJECT), false);
        JsonNode foreign = call(run(elsewhere), UUID.randomUUID().toString());
        assertEquals("WEBHOOK_TARGET_REJECTED", foreign.path("errorCode").asText());
        assertEquals(1, received.size());

        // A redirect is not followed.
        answer.set(new Answer(302, "", 0, origin + "/elsewhere"));
        JsonNode moved = call(run(plain), UUID.randomUUID().toString());
        assertEquals("FAILED", moved.path("status").asText());
        assertEquals("HTTP_STATUS_REJECTED", moved.path("errorCode").asText());
        assertEquals(List.of("/hooks/flow", "/hooks/flow"), received.stream().map(Received::path).toList());

        // 500 to a receiver not marked idempotent: it may have acted, so the outcome is unknown.
        answer.set(new Answer(500, "{}", 0, null));
        assertEquals("OUTCOME_UNKNOWN", call(run(plain), UUID.randomUUID().toString()).path("status").asText());
        // The same to an idempotent receiver is a failure that may be retried.
        String idempotent = workflowWithWebhook(project, profileVersion, true);
        JsonNode retryable = call(run(idempotent), UUID.randomUUID().toString());
        assertEquals("FAILED", retryable.path("status").asText());
        assertEquals("HTTP_STATUS_REJECTED", retryable.path("errorCode").asText());

        // No answer in time: unknown, and asking again with the same requestId sends nothing.
        answer.set(new Answer(200, "{}", 7_000, null));
        String slowRun = run(plain);
        String slowKey = UUID.randomUUID().toString();
        assertEquals("OUTCOME_UNKNOWN", call(slowRun, slowKey).path("status").asText());
        int sent = received.size();
        assertEquals("OUTCOME_UNKNOWN", call(slowRun, slowKey).path("status").asText());
        assertEquals(sent, received.size());

        // The real address policy refuses loopback even with every private range allowed.
        ConnectorHttpProperties open = new ConnectorHttpProperties();
        open.setEnabled(true);
        open.setAllowPrivateHttp(true);
        open.setAllowedOrigins(List.of(origin));
        open.setPrivateCidrs(List.of("0.0.0.0/0", "::/0"));
        assertThrows(BusinessException.class, () -> new ConnectorTargetPolicy(open).validateAddresses(
            URI.create(origin + "/hooks/flow"), new InetAddress[] {InetAddress.getLoopbackAddress()}));
    }

    private JsonNode webhookDescriptor() throws Exception {
        for (JsonNode descriptor : data(get("/node-executors"), null)) {
            if ("webhook.post".equals(descriptor.path("executorId").asText())) return descriptor;
        }
        throw new AssertionError("webhook.post is not listed");
    }

    private String profile(String project) throws Exception {
        return data(post("/projects/" + project + "/http-profiles"), mapper.readTree("""
            {"name":"Hooks %s","baseOrigin":"%s","enabled":true,
             "operations":[{"operationId":"notify","method":"POST","relativePath":"/hooks/flow","successStatuses":[200]}]}
            """.formatted(UUID.randomUUID().toString().substring(0, 8), origin))).path("profileVersionId").asText();
    }

    /** One node whose executor is the webhook; returns "workflowId revisionId". */
    private String workflowWithWebhook(String project, String profileVersion, boolean idempotent) throws Exception {
        String workflow = data(post("/workflows"), Map.of("projectId", project, "workflowName", "Notify " + UUID.randomUUID()))
            .path("workflowId").asText();
        String process = data(post("/processes"), Map.of("workflowId", workflow, "processName", "Notify"))
            .path("processId").asText();
        data(put("/processes/" + process + "/executor"), Map.of("executorId", "webhook.post", "expectedVersion", 0,
            "config", Map.of("profileVersionId", profileVersion, "operationId", "notify", "idempotent", idempotent)));
        String revision = data(post("/workflows/" + workflow + "/revisions"), null).path("workflowRevisionId").asText();
        return workflow + " " + revision;
    }

    private String run(String workflowAndRevision) throws Exception {
        String[] parts = workflowAndRevision.split(" ");
        return data(post("/flow-runs/graph"), Map.of("workflowId", parts[0], "workflowRevisionId", parts[1],
            "runType", "actual", "inputPayload", Map.of("attrs", Map.of("orderNo", 7)))).path("flowRunId").asText();
    }

    private JsonNode call(String runId, String requestId) throws Exception {
        String stepId = data(get("/flow-runs/" + runId + "/steps"), null).get(0).path("stepId").asText();
        return data(post("/flow-runs/" + runId + "/steps/" + stepId + "/executor-calls"), Map.of("requestId", requestId));
    }

    private JsonNode data(MockHttpServletRequestBuilder request, Object body) throws Exception {
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(body));
        request.header("Authorization", "Bearer " + jwtProvider.generateAccessToken(DEMO_OWNER));
        return mapper.readTree(mockMvc.perform(request).andExpect(status().isOk())
            .andReturn().getResponse().getContentAsString()).path("data");
    }
}
