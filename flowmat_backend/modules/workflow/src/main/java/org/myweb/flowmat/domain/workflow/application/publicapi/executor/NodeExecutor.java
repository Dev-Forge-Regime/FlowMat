package org.myweb.flowmat.domain.workflow.application.publicapi.executor;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;

/**
 * A node executor (docs/architecture/adr/ADR-082-node-executor-spi.md): it describes itself, runs one attempt of a node
 * and, for work it accepted to finish later, reports on it and cancels it. The host (the flow run) keeps every state and
 * record; an executor keeps nothing that a restart would need.
 */
public interface NodeExecutor {
    ExecutorDescriptor descriptor();

    /**
     * The fields of {@link #validateConfig}'s config, so that a screen can draw a form for them (ADR-096). Empty when the
     * executor describes none; such settings are changed through the API or a screen of their own.
     */
    default List<ExecutorSetting> settings() {
        return List.of();
    }

    /**
     * Checks a node's settings before they are saved and again when a revision is published. Throws a 400 business
     * exception whose message says what is wrong.
     */
    void validateConfig(JsonNode config);

    /** Runs one attempt. Never throws for a bad input: that is a {@link ExecutorOutcome.Failed} with a reason. */
    ExecutorOutcome execute(ExecutorRequest request);

    /**
     * Looks up a call this executor accepted ({@code jobId}) or whose outcome the host did not learn ({@code jobId} null,
     * found by {@code requestId}). Sends nothing again. The default knows nothing more.
     */
    default ExecutorOutcome lookUp(ExecutorRequest request, String jobId) {
        return new ExecutorOutcome.Unknown("The executor cannot look up earlier calls.");
    }

    /** Cancels accepted work. The default cannot, and says so with {@link CancelOutcome#NOT_CANCELLABLE}. */
    default CancelOutcome cancel(ExecutorRequest request, String jobId) {
        return CancelOutcome.NOT_CANCELLABLE;
    }

    /**
     * Why this server cannot run the executor now (for example, it is turned off by the deployment), or null when it can.
     * Shown where a node's executor is chosen, so a person sees the reason before a run fails with it.
     */
    default String unavailableReason() {
        return null;
    }

    enum CancelOutcome { CANCELLED, NOT_CANCELLABLE, ALREADY_FINISHED }
}
