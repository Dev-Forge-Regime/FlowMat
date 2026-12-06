package org.myweb.flowmat.domain.workflow.api.dto.response;

import com.fasterxml.jackson.databind.JsonNode;

/** A node's executor as fixed in a published revision: the exact version runs it (ADR-082 decision 4). */
public record NodeExecutorPinResponse(String processId, String executorId, String executorVersion, JsonNode config) {
}
