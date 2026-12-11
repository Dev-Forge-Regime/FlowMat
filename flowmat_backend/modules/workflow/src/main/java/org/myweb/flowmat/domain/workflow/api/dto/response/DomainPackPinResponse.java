package org.myweb.flowmat.domain.workflow.api.dto.response;

import java.util.List;

/** A pack used by a published revision, at the version it was published with, and its nodes (ADR-083 decision 5). */
public record DomainPackPinResponse(String packId, String version, List<Node> nodes) {
    public record Node(String processId, String nodeTypeId) { }
}
