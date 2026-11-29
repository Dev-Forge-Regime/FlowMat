package org.myweb.flowmat.domain.production.api.dto.response;

/**
 * An output port that brings an item, on a workflow's latest published revision (docs/architecture/adr/ADR-055-order-to-plan.md
 * decision 1). {@code terminal}: nothing downstream takes from it, so it is where the flow ends.
 */
public record PlanTargetResponse(String workflowId, String workflowName, String revisionId, int revisionNo, String processId,
                                 String processName, String processIoId, String portName, String unit, boolean terminal) {
}
