package org.myweb.flowmat.domain.workflow.application.executor;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.Set;
import org.myweb.flowmat.domain.connector.application.publicapi.ConnectorHttpGateway;
import org.myweb.flowmat.domain.connector.application.publicapi.ConnectorHttpOutcome;
import org.myweb.flowmat.domain.connector.application.publicapi.ConnectorProfileOperation;
import org.myweb.flowmat.domain.connector.application.publicapi.ConnectorProfileQuery;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorDescriptor;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorOutcome;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorRequest;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.NodeExecutor;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Component;

/**
 * {@code webhook.post}: sends the step's input to another system and so changes it
 * (docs/architecture/adr/ADR-084-webhook-executor.md). It never takes a URL: the node names an approved POST operation of
 * the project's HTTP profile, and the one connector gateway sends it, with the deployment's allowed origins, the private,
 * loopback and metadata address checks, no redirects and its size and time limits. Off unless the deployment turns
 * connector HTTP on.
 *
 * <pre>{"profileVersionId": "...", "operationId": "notify", "idempotent": false}</pre>
 *
 * <p>A call that may have reached the other system and whose result is not known is {@link ExecutorOutcome.Unknown}. It
 * is sent again, with the same {@code Idempotency-Key}, only when the node says the receiver is idempotent.
 */
@Component
class WebhookPostExecutor implements NodeExecutor {
    static final String ID = "webhook.post";
    static final String VERSION = "1.0.0";
    private static final Set<String> FIELDS = Set.of("profileVersionId", "operationId", "idempotent");
    /** Nothing reached the other system, and trying again later may work. */
    private static final Set<String> NOT_SENT_RETRYABLE = Set.of("DNS_FAILURE", "BUSY");
    // Longer than the gateway's own total limit (15 s), so the gateway ends a slow call and says how it ended.
    private static final ExecutorDescriptor DESCRIPTOR = new ExecutorDescriptor(ID, VERSION,
        ExecutorDescriptor.Kind.HTTP, ExecutorDescriptor.SideEffects.EXTERNAL, 30, "Webhook (POST)");

    private final ConnectorProfileQuery profiles;
    private final ConnectorHttpGateway gateway;
    private final ObjectMapper mapper;

    WebhookPostExecutor(ConnectorProfileQuery profiles, ConnectorHttpGateway gateway, ObjectMapper mapper) {
        this.profiles = profiles;
        this.gateway = gateway;
        this.mapper = mapper;
    }

    @Override
    public ExecutorDescriptor descriptor() {
        return DESCRIPTOR;
    }

    @Override
    public String unavailableReason() {
        return gateway.enabled() ? null : "Webhooks are turned off on this server.";
    }

    @Override
    public void validateConfig(JsonNode config) {
        if (config == null || !config.isObject()) throw bad("config must be an object.");
        config.fieldNames().forEachRemaining(name -> {
            if (!FIELDS.contains(name)) throw bad("config." + name + " is not a webhook.post setting.");
        });
        text(config, "profileVersionId");
        text(config, "operationId");
        if (config.has("idempotent") && !config.get("idempotent").isBoolean()) {
            throw bad("config.idempotent must be true or false.");
        }
    }

    @Override
    public ExecutorOutcome execute(ExecutorRequest request) {
        if (!gateway.enabled()) {
            return new ExecutorOutcome.Failed("WEBHOOK_DISABLED", "Webhooks are turned off on this server.", false);
        }
        JsonNode config = request.config();
        ConnectorProfileOperation operation;
        try {
            operation = profiles.requireOperation(request.projectId(), config.path("profileVersionId").asText(),
                config.path("operationId").asText());
        } catch (BusinessException | IllegalStateException rejected) {
            return new ExecutorOutcome.Failed("WEBHOOK_TARGET_REJECTED",
                "The webhook's HTTP profile operation is not allowed or not found.", false);
        }
        if (!"POST".equals(operation.method())) {
            return new ExecutorOutcome.Failed("WEBHOOK_TARGET_REJECTED", "A webhook's operation must be a POST.", false);
        }
        ConnectorHttpOutcome outcome = gateway.execute(operation, body(request), request.requestId());
        return outcome(outcome, config.path("idempotent").asBoolean(false));
    }

    /**
     * A call whose result the host did not learn. Sent again with the same key only to an idempotent receiver, which
     * answers a resend with the first result; otherwise a person checks the other system.
     */
    @Override
    public ExecutorOutcome lookUp(ExecutorRequest request, String jobId) {
        if (jobId == null && request.config() != null && request.config().path("idempotent").asBoolean(false)) {
            return execute(request);
        }
        return new ExecutorOutcome.Unknown("The other system may have received this call. Check it there and report "
            + "the result, because the receiver is not marked idempotent.");
    }

    private JsonNode body(ExecutorRequest request) {
        ObjectNode body = mapper.createObjectNode();
        body.put("requestId", request.requestId());
        body.put("flowRunId", request.flowRunId());
        body.put("stepId", request.stepId());
        body.put("attemptNo", request.attemptNo());
        JsonNode attrs = request.input() == null ? null : request.input().get("attrs");
        body.set("input", attrs == null ? mapper.createObjectNode() : attrs.deepCopy());
        return body;
    }

    private ExecutorOutcome outcome(ConnectorHttpOutcome outcome, boolean idempotent) {
        String code = outcome.errorCode();
        Integer status = outcome.httpStatus();
        switch (outcome.status()) {
            case "SUCCEEDED" -> {
                ObjectNode attrs = mapper.createObjectNode();
                attrs.put("status", status);
                if (outcome.response() != null && outcome.response().isObject()) attrs.set("response", outcome.response());
                ObjectNode output = mapper.createObjectNode();
                output.set("attrs", attrs);
                return new ExecutorOutcome.Succeeded(output);
            }
            case "HTTP_REJECTED" -> {
                if (status != null && status >= 300 && status < 400) {
                    return new ExecutorOutcome.Failed("HTTP_STATUS_REJECTED",
                        "The receiver answered " + status + "; redirects are not followed.", false);
                }
                if (status != null && (status >= 500 || status == 408 || status == 429)) {
                    String message = "The receiver answered " + status + ".";
                    return idempotent ? new ExecutorOutcome.Failed("HTTP_STATUS_REJECTED", message, true)
                        : new ExecutorOutcome.Unknown(message + " It may have acted on the call; it is not sent again "
                            + "because the receiver is not marked idempotent.");
                }
                return new ExecutorOutcome.Failed("HTTP_STATUS_REJECTED", "The receiver answered " + status + ".", false);
            }
            case "TRANSPORT_FAILED" -> {
                if (outcome.mayHaveBeenSent()) return unknown(code);
                if ("CONNECTOR_DISABLED".equals(code)) {
                    return new ExecutorOutcome.Failed("WEBHOOK_DISABLED", "Webhooks are turned off on this server.", false);
                }
                boolean retryable = NOT_SENT_RETRYABLE.contains(code);
                return new ExecutorOutcome.Failed(code == null ? "TRANSPORT_FAILED" : code,
                    "The call was not sent (" + (code == null ? "TRANSPORT_FAILED" : code) + ").", retryable);
            }
            default -> {
                return unknown(code);
            }
        }
    }

    private static ExecutorOutcome unknown(String code) {
        return new ExecutorOutcome.Unknown("The call may have reached the receiver, but its result is not known ("
            + (code == null ? "OUTCOME_UNKNOWN" : code) + ").");
    }

    private static void text(JsonNode config, String field) {
        JsonNode value = config.get(field);
        if (value == null || !value.isTextual() || value.textValue().isBlank() || value.textValue().length() > 100) {
            throw bad("config." + field + " must be text of 1 to 100 characters.");
        }
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
