package org.myweb.flowmat.domain.production.application;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.production.api.dto.response.PlanTargetResponse;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.workflow.application.publicapi.WorkflowProductionQuery;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Where a plan for an item can aim (docs/architecture/adr/ADR-055-order-to-plan.md decision 1): the output ports that bring it on
 * each workflow's latest published revision, ports where the flow ends first. A workflow never published is left out.
 */
@Service
@RequiredArgsConstructor
public class PlanTargetService {
    private final WorkflowProductionQuery workflows;
    private final ProjectAccess access;
    private final ObjectMapper objectMapper;

    @Transactional(readOnly = true)
    public List<PlanTargetResponse> targets(String projectId, String itemId) {
        if (projectId == null || projectId.isBlank() || itemId == null || itemId.isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId and itemId are required.");
        }
        access.requireProjectReadAccess(projectId.trim());
        List<PlanTargetResponse> found = new ArrayList<>();
        for (WorkflowProductionQuery.ProjectWorkflow workflow : workflows.projectWorkflows(projectId.trim())) {
            workflows.latestPublishedRevision(workflow.workflowId())
                .ifPresent(revision -> found.addAll(targets(workflow, revision, itemId.trim())));
        }
        return found.stream()
            .sorted(Comparator.comparing((PlanTargetResponse one) -> !one.terminal())
                .thenComparing(PlanTargetResponse::workflowName, Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparing(PlanTargetResponse::processIoId))
            .toList();
    }

    private List<PlanTargetResponse> targets(WorkflowProductionQuery.ProjectWorkflow workflow, WorkflowProductionQuery.Revision revision,
                                             String itemId) {
        JsonNode snapshot = read(revision.snapshotJson());
        Map<String, String> processNames = new HashMap<>();
        snapshot.path("processes").forEach(process -> processNames.put(process.path("processId").asText(), process.path("processName").asText(null)));
        Set<String> feeding = new HashSet<>();
        snapshot.path("connections").forEach(connection -> {
            if (connection.path("fromIoId").isTextual()) {
                feeding.add(connection.path("fromIoId").asText());
            }
        });
        List<PlanTargetResponse> found = new ArrayList<>();
        for (JsonNode port : snapshot.path("processIos")) {
            if (!"output".equals(port.path("direction").asText()) || !itemId.equals(port.path("itemId").asText(null))) {
                continue;
            }
            String portId = port.path("processIoId").asText();
            String processId = port.path("processId").asText();
            found.add(new PlanTargetResponse(workflow.workflowId(), workflow.workflowName(), revision.workflowRevisionId(),
                revision.revisionNo(), processId, processNames.get(processId), portId, port.path("ioName").asText(null),
                port.path("unit").asText(null), !feeding.contains(portId)));
        }
        return found;
    }

    private JsonNode read(String json) {
        try {
            return objectMapper.readTree(json == null ? "{}" : json);
        } catch (JsonProcessingException error) {
            throw new IllegalStateException("A published revision's snapshot is not JSON.", error);
        }
    }
}
