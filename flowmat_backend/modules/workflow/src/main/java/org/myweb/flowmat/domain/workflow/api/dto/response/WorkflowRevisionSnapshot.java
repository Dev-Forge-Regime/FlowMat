package org.myweb.flowmat.domain.workflow.api.dto.response;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;
import org.myweb.flowmat.domain.workflow.annotation.api.dto.response.CanvasAnnotationResponse;
import org.myweb.flowmat.domain.workflow.editor.api.dto.response.EditorDocumentResponse;
import org.myweb.flowmat.domain.workflow.guide.api.dto.response.GuidedViewResponse;

/** Data fixed when a workflow draft is published; session state and Redis cursors are excluded. */
public record WorkflowRevisionSnapshot(
    int schemaVersion,
    WorkflowResponse workflow,
    JsonNode canvasSnapshot,
    JsonNode simulationConfig,
    List<ProcessResponse> processes,
    List<ProcessIoResponse> processIos,
    List<ProcessConnectionResponse> connections,
    List<CanvasAnnotationResponse> annotations,
    EditorDocumentResponse editorDocument,
    /** Nodes with an execution policy, as fixed at publish (docs/domain/flow-run-execution-policy.md EP3). */
    List<NodeExecutionPolicyResponse> nodePolicies,
    @JsonInclude(JsonInclude.Include.NON_EMPTY) List<NodeExecutionBindingResponse> nodeBindings,
    /** The guided views as they were at publish (ADR-037); left out when there were none. */
    @JsonInclude(JsonInclude.Include.NON_EMPTY) List<GuidedViewResponse> guidedViews,
    /** Nodes' execution requirements as fixed at publish (ADR-043 decision 4); left out when there were none. */
    @JsonInclude(JsonInclude.Include.NON_EMPTY) List<ProcessRequirementResponse> processRequirements,
    /** Nodes' executors at the version that runs them (docs/architecture/adr/ADR-082-node-executor-spi.md decision 4). */
    @JsonInclude(JsonInclude.Include.NON_EMPTY) List<NodeExecutorPinResponse> nodeExecutors,
    /** Domain packs the nodes came from, at the version published (docs/architecture/adr/ADR-083-domain-pack-format.md). */
    @JsonInclude(JsonInclude.Include.NON_EMPTY) List<DomainPackPinResponse> domainPacks,
    /**
     * How many steps a process on a loop may have in one run of this revision; left out when it has no loop
     * (docs/architecture/adr/ADR-086-executor-flow-loops.md decision 5).
     */
    @JsonInclude(JsonInclude.Include.NON_NULL) Integer loopPasses
) {
}
