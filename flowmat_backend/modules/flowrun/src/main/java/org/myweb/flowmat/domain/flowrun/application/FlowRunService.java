package org.myweb.flowmat.domain.flowrun.application;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.cfg.JsonNodeFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.flowrun.api.dto.request.FlowRunFinishRequest;
import org.myweb.flowmat.domain.flowrun.api.dto.request.FlowRunCancelRequest;
import org.myweb.flowmat.domain.flowrun.api.dto.request.FlowRunFailRequest;
import org.myweb.flowmat.domain.flowrun.api.dto.request.FlowRunStartRequest;
import org.myweb.flowmat.domain.flowrun.api.dto.response.FlowRunPageResponse;
import org.myweb.flowmat.domain.flowrun.api.dto.response.FlowRunResponse;
import org.myweb.flowmat.domain.flowrun.domain.entity.FlowRun;
import org.myweb.flowmat.domain.flowrun.domain.entity.FlowRunStep;
import org.myweb.flowmat.domain.flowrun.repository.FlowRunEventRepository;
import org.myweb.flowmat.domain.flowrun.repository.FlowRunRepository;
import org.myweb.flowmat.domain.flowrun.repository.FlowRunStepRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.workflow.application.publicapi.WorkflowAccess;
import org.myweb.flowmat.domain.workflow.application.publicapi.WorkflowAccessView;
import org.myweb.flowmat.domain.workflow.application.publicapi.WorkflowProductionQuery;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.paging.KeysetCursor;
import org.myweb.flowmat.global.paging.ListPredicates;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class FlowRunService {

    static final Set<String> RUN_TYPES = Set.of("actual", "simulation", "test", "dry_run");

    private final FlowRunRepository flowRunRepository;
    private final FlowRunStepRepository stepRepository;
    private final FlowRunEventRecorder eventRecorder;
    private final FlowRunEventRepository eventRepository;
    private final WorkflowProductionQuery workflowQuery;
    private final ProjectAccess projectAccessService;
    private final WorkflowAccess workflowAccess;
    private final IdGenerator idGenerator;
    private final ObjectMapper objectMapper;
    private final FlowRunTermination termination;

    @Transactional
    public FlowRunResponse start(FlowRunStartRequest request) {
        return start(request, "manual");
    }

    @Transactional
    public FlowRunResponse startGraph(FlowRunStartRequest request) {
        return start(request, "graph");
    }

    private FlowRunResponse start(FlowRunStartRequest request, String executionMode) {
        // Retire holds this same lock, so a start observes the committed revision status.
        WorkflowAccessView workflow = workflowAccess.requireWriteAndLock(request.workflowId().trim());
        // Read through the workflow context's public query, not its repository (ADR-002).
        WorkflowProductionQuery.Revision revision = workflowQuery
            .findRevision(request.workflowRevisionId().trim(), workflow.workflowId())
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND,
                "Workflow revision was not found for this workflow."));
        if (!"published".equals(revision.status())) {
            throw new BusinessException(ErrorCode.CONFLICT, "Retired workflow revisions cannot start new runs.");
        }
        String runType = request.runType().trim().toLowerCase();
        if (!RUN_TYPES.contains(runType)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "Unknown flow run type.");
        }
        JsonNode input = request.inputPayload() != null ? request.inputPayload() : objectMapper.createObjectNode();
        FlowRunGraph graph = null;
        if ("graph".equals(executionMode)) {
            if (!input.isObject()) {
                throw new BusinessException(ErrorCode.BAD_REQUEST, "Graph inputPayload must be an object.");
            }
            graph = FlowRunGraph.from(readJson(revision.snapshotJson()));
        }

        FlowRun run = new FlowRun();
        run.setFlowRunId(idGenerator.generate());
        run.setProjectId(workflow.projectId());
        run.setWorkflowId(workflow.workflowId());
        run.setWorkflowRevisionId(revision.workflowRevisionId());
        run.setRunType(runType);
        run.setExecutionMode(executionMode);
        run.setStatus("running");
        run.setInputPayload(writeJson(input));
        run.setStartedAt(OffsetDateTime.now(ZoneOffset.UTC));
        run.setRequestedBy(projectAccessService.requireCurrentUserId());
        flowRunRepository.saveAndFlush(run);
        eventRecorder.record(run.getFlowRunId(), null, "run_started",
            readJson(run.getInputPayload()), run.getRequestedBy());
        if (graph != null) {
            createRootSteps(run, graph, input, run.getRequestedBy());
        }
        return toResponse(run);
    }

    /**
     * One planned step for each root node of the graph as the run starts. A production-linked run gets them the same way
     * (docs/architecture/adr/ADR-011-production-steps.md decision 1).
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void createRootSteps(FlowRun run, FlowRunGraph graph, JsonNode input, String actorId) {
        int sequence = 0;
        for (String nodeId : graph.roots()) {
            FlowRunStep step = new FlowRunStep();
            step.setStepId(idGenerator.generate());
            step.setFlowRunId(run.getFlowRunId());
            step.setNodeId(nodeId);
            step.setStatus("planned");
            step.setSequenceNo(++sequence);
            step.setInputSnapshot(run.getInputPayload());
            stepRepository.saveAndFlush(step);
            eventRecorder.record(run.getFlowRunId(), step.getStepId(), "step_created", input, actorId);
        }
    }

    public List<FlowRunResponse> list(String workflowId) {
        workflowAccess.requireRead(workflowId);
        List<FlowRun> runs = flowRunRepository.findAllByWorkflowIdOrderByStartedAtDesc(workflowId);
        return responses(runs);
    }

    /** A page of the workflow's runs, the last started first (docs/architecture/adr/ADR-103-list-paging.md). */
    public FlowRunPageResponse search(String workflowId, Integer limit, String cursor) {
        workflowAccess.requireRead(workflowId);
        int size = KeysetCursor.limit(limit);
        KeysetCursor after = KeysetCursor.decode(cursor);
        Specification<FlowRun> spec = (root, query, cb) -> after == null ? cb.equal(root.get("workflowId"), workflowId)
            : cb.and(cb.equal(root.get("workflowId"), workflowId), ListPredicates.after(cb, root, "startedAt", "flowRunId", after));
        KeysetCursor.Page<FlowRun> page = KeysetCursor.page(
            flowRunRepository.findBy(spec, found -> found.sortBy(Sort.by(Sort.Order.desc("startedAt"), Sort.Order.desc("flowRunId"))).limit(size + 1).all()),
            size, one -> new KeysetCursor(one.getStartedAt(), one.getFlowRunId()));
        return new FlowRunPageResponse(responses(page.rows()), page.nextCursor());
    }

    private List<FlowRunResponse> responses(List<FlowRun> runs) {
        Map<String, List<String>> limits = loopLimits(runs);
        return runs.stream().map(run -> toResponse(run, limits.getOrDefault(run.getFlowRunId(), List.of()))).toList();
    }

    public FlowRunResponse get(String flowRunId) {
        FlowRun run = findRun(flowRunId);
        projectAccessService.requireProjectReadAccess(run.getProjectId());
        return toResponse(run);
    }

    @Transactional
    public FlowRunResponse finish(String flowRunId, FlowRunFinishRequest request) {
        FlowRun run = lockedWritableGenericRun(flowRunId);
        if (stepRepository.existsByFlowRunIdAndStatusNotIn(flowRunId, Set.of("completed", "skipped"))) {
            throw new BusinessException(ErrorCode.CONFLICT,
                "Every recorded step must complete or be skipped before the flow run can finish.");
        }
        run.setStatus("finished");
        run.setOutputPayload(request != null && request.outputPayload() != null
            ? writeJson(request.outputPayload()) : null);
        run.setEndedAt(OffsetDateTime.now(ZoneOffset.UTC));
        flowRunRepository.save(run);
        eventRecorder.record(run.getFlowRunId(), null, "run_finished",
            readJson(run.getOutputPayload()), projectAccessService.requireCurrentUserId());
        return toResponse(run);
    }

    @Transactional
    public FlowRunResponse cancel(String flowRunId, FlowRunCancelRequest request) {
        String reason = request.reason().trim();
        JsonNode payload = objectMapper.createObjectNode().put("reason", reason);
        return stop(flowRunId, "cancelled", "RUN_CANCELLED", reason, payload);
    }

    @Transactional
    public FlowRunResponse fail(String flowRunId, FlowRunFailRequest request) {
        String errorCode = request.errorCode().trim();
        JsonNode payload = objectMapper.createObjectNode()
            .put("errorCode", errorCode).put("errorMessage", request.errorMessage());
        return stop(flowRunId, "failed", errorCode, request.errorMessage(), payload);
    }

    /**
     * Fails a running generic run whose row the caller holds locked, for an actor it has authorized; a null actor is the
     * system, after a timeout (docs/domain/flow-run-execution-policy.md EP7).
     */
    public FlowRunResponse failLocked(FlowRun run, String errorCode, String errorMessage, String actorId) {
        JsonNode payload = objectMapper.createObjectNode().put("errorCode", errorCode).put("errorMessage", errorMessage);
        return stop(run, "failed", errorCode, errorMessage, payload, actorId);
    }

    private FlowRunResponse stop(String flowRunId, String terminalStatus, String errorCode,
        String errorMessage, JsonNode payload) {
        FlowRun run = lockedWritableGenericRun(flowRunId);
        return stop(run, terminalStatus, errorCode, errorMessage, payload, projectAccessService.requireCurrentUserId());
    }

    private FlowRunResponse stop(FlowRun run, String terminalStatus, String errorCode, String errorMessage, JsonNode payload,
        String actor) {
        termination.stop(run, terminalStatus, errorCode, errorMessage, payload, actor);
        return toResponse(run);
    }

    private FlowRun lockedWritableGenericRun(String flowRunId) {
        FlowRun run = flowRunRepository.findLockedByFlowRunId(flowRunId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        projectAccessService.requireProjectWriteAccess(run.getProjectId());
        if (run.getProductionRunId() != null) {
            throw new BusinessException(ErrorCode.CONFLICT,
                "Linked production runs must be managed through the production run API.");
        }
        if (!"running".equals(run.getStatus())) {
            throw new BusinessException(ErrorCode.CONFLICT, "Flow run has already ended.");
        }
        return run;
    }

    private FlowRun findRun(String flowRunId) {
        return flowRunRepository.findById(flowRunId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    }

    /** The nodes each run's loop limit stopped, once each, read from what routing recorded (ADR-086 decision 2). */
    private Map<String, List<String>> loopLimits(List<FlowRun> runs) {
        if (runs.isEmpty()) return Map.of();
        Map<String, List<String>> nodes = new HashMap<>();
        for (FlowRunEventRepository.LoopLimit limit : eventRepository.findLoopLimits(
            runs.stream().map(FlowRun::getFlowRunId).toList())) {
            List<String> reached = nodes.computeIfAbsent(limit.getFlowRunId(), ignored -> new ArrayList<>());
            if (!reached.contains(limit.getNodeId())) reached.add(limit.getNodeId());
        }
        return nodes;
    }

    private FlowRunResponse toResponse(FlowRun run) {
        return toResponse(run, loopLimits(List.of(run)).getOrDefault(run.getFlowRunId(), List.of()));
    }

    private FlowRunResponse toResponse(FlowRun run, List<String> loopLimitNodeIds) {
        return new FlowRunResponse(
            run.getFlowRunId(), run.getProjectId(), run.getWorkflowId(), run.getWorkflowRevisionId(),
            run.getProductionRunId(), run.getRunType(), run.getExecutionMode(), run.getStatus(),
            readJson(run.getInputPayload()), readJson(run.getOutputPayload()),
            run.getStartedAt(), run.getEndedAt(), run.getRequestedBy(),
            !loopLimitNodeIds.isEmpty(), loopLimitNodeIds
        );
    }

    private String writeJson(JsonNode value) {
        try {
            return objectMapper.writeValueAsString(value);
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("Flow run payload could not be serialized.", exception);
        }
    }

    private JsonNode readJson(String value) {
        if (value == null) {
            return null;
        }
        try {
            // Decimals stay exact, as conditions and totals compare them.
            return objectMapper.reader().with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS).without(JsonNodeFeature.STRIP_TRAILING_BIGDECIMAL_ZEROES).readTree(value);
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("Stored flow run payload is invalid.", exception);
        }
    }
}
