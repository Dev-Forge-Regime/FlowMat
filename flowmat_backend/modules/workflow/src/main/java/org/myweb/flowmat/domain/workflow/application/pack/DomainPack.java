package org.myweb.flowmat.domain.workflow.application.pack;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;
import java.util.Optional;

/** A domain pack as declared in its manifest (docs/architecture/adr/ADR-083-domain-pack-format.md). */
public record DomainPack(String id, String version, int formatVersion, String title, String description, List<NodeType> nodeTypes) {

    public Optional<NodeType> nodeType(String nodeTypeId) {
        return nodeTypes.stream().filter(type -> type.id().equals(nodeTypeId)).findFirst();
    }

    /** {@code executorId} null: a person reports the node's steps. */
    public record NodeType(String id, String title, String description, String executorId, String executorVersion,
        JsonNode config, List<Port> inputs, List<Port> outputs, Integer timeoutSeconds, Integer retryLimit) {
    }

    public record Port(String name, String resourceType, JsonNode schema, String validationRule) {
    }
}
