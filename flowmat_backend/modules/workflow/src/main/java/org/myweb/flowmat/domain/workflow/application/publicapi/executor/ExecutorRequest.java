package org.myweb.flowmat.domain.workflow.application.publicapi.executor;

import com.fasterxml.jackson.databind.JsonNode;

/**
 * One attempt of a node, as the host hands it to the executor. {@code requestId} is the caller's idempotency key: an
 * executor with external side effects passes it on so that the other system can tell a resend from a new request.
 */
public record ExecutorRequest(String projectId, String flowRunId, String stepId, int attemptNo, String requestId,
    String nodeId, JsonNode config, JsonNode input) {
}
