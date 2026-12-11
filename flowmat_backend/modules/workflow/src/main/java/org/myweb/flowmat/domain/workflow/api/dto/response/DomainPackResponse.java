package org.myweb.flowmat.domain.workflow.api.dto.response;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;

/** A domain pack this server carries and its node types (docs/architecture/adr/ADR-083-domain-pack-format.md). */
public record DomainPackResponse(String packId, String version, String title, String description, List<NodeType> nodeTypes) {
    public record NodeType(String nodeTypeId, String title, String description, String executorId, String executorVersion,
        JsonNode config, List<Port> inputs, List<Port> outputs, Integer timeoutSeconds, Integer retryLimit) { }

    public record Port(String name, String resourceType, JsonNode schema, String validationRule) { }
}
