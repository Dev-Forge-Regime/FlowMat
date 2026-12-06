package org.myweb.flowmat.domain.flowrun.api.dto.response;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.OffsetDateTime;

/** One executor call and what it ended with (docs/architecture/adr/ADR-082-node-executor-spi.md decision 3). */
public record FlowRunExecutorCallResponse(String callId, String flowRunId, String stepId, String attemptId,
    String requestId, String executorId, String executorVersion, String status, String jobId, String errorCode,
    String errorMessage, JsonNode output, OffsetDateTime startedAt, OffsetDateTime deadlineAt, OffsetDateTime endedAt) {
}
