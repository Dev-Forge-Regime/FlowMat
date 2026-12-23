package org.myweb.flowmat.domain.workflow.api.dto.response;

import com.fasterxml.jackson.databind.JsonNode;

/** A draft node's executor; {@code executorId} null and version 0 when it has none. */
public record ProcessExecutorResponse(String processId, String executorId, String executorVersion, JsonNode config,
    long version, PackDefault packDefault) {

    /**
     * What the domain pack's node type set, when the node was made from one and still runs that executor (ADR-096);
     * otherwise null.
     */
    public record PackDefault(String packId, String packVersion, String nodeTypeId, JsonNode config) { }
}
