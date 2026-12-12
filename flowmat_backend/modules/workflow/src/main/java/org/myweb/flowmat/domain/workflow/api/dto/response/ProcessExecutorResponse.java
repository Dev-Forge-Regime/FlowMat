package org.myweb.flowmat.domain.workflow.api.dto.response;

import com.fasterxml.jackson.databind.JsonNode;

/** A draft node's executor; {@code executorId} null and version 0 when it has none. */
public record ProcessExecutorResponse(String processId, String executorId, String executorVersion, JsonNode config,
    long version) {
}
