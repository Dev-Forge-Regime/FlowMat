package org.myweb.flowmat.domain.workflow.api.dto.request;

/** A node from a domain pack's node type; {@code processName} defaults to the node type's title (ADR-083 decision 4). */
public record PackNodeCreateRequest(String packId, String nodeTypeId, String processName, Double posX, Double posY) {
}
