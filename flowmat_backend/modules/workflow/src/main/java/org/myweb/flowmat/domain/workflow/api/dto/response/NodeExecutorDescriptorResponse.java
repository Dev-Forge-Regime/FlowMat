package org.myweb.flowmat.domain.workflow.api.dto.response;

/** One executor this server carries (ADR-082 decision 2). */
public record NodeExecutorDescriptorResponse(String executorId, String version, String kind, String sideEffects,
    int timeoutSeconds, String title, String unavailableReason) {
}
