package org.myweb.flowmat.domain.workflow.api.dto.request;

/**
 * A node from a domain pack's node type; {@code processName} defaults to the node type's title (ADR-083 decision 4) and
 * {@code packVersion} to the pack's first version, so a caller that names none gets what it got before (ADR-085).
 */
public record PackNodeCreateRequest(String packId, String nodeTypeId, String processName, Double posX, Double posY,
    String packVersion) {
}
