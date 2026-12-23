package org.myweb.flowmat.domain.workflow.api.dto.response;

import java.util.List;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorSetting;

/** One executor this server carries (ADR-082 decision 2). */
public record NodeExecutorDescriptorResponse(String executorId, String version, String kind, String sideEffects,
    int timeoutSeconds, String title, String unavailableReason, List<ExecutorSetting> settings) {
}
