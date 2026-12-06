package org.myweb.flowmat.domain.workflow.application.publicapi.executor;

import com.fasterxml.jackson.databind.JsonNode;

/** What one call ended with (ADR-082 decision 3). */
public sealed interface ExecutorOutcome {
    /** The node's output, as a step's outputSnapshot ({@code {"attrs": {...}}} and the like). */
    record Succeeded(JsonNode output) implements ExecutorOutcome { }

    /**
     * It did not work, and the executor knows that. {@code retryable} false: the same input fails the same way, so the
     * connection's retry policy is not applied.
     */
    record Failed(String code, String message, boolean retryable) implements ExecutorOutcome { }

    /** Long work: the result comes later and is looked up with {@code jobId}. */
    record Accepted(String jobId) implements ExecutorOutcome { }

    /** It may or may not have happened. Never sent again blindly; looked up with the same requestId. */
    record Unknown(String reason) implements ExecutorOutcome { }
}
