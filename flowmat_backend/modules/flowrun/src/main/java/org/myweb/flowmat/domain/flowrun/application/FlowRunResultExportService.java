package org.myweb.flowmat.domain.flowrun.application;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.cfg.JsonNodeFeature;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.NullNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.flowrun.domain.entity.FlowRun;
import org.myweb.flowmat.domain.flowrun.domain.entity.FlowRunEvent;
import org.myweb.flowmat.domain.flowrun.domain.entity.FlowRunExecutorCall;
import org.myweb.flowmat.domain.flowrun.domain.entity.FlowRunStep;
import org.myweb.flowmat.domain.flowrun.repository.FlowRunEventRepository;
import org.myweb.flowmat.domain.flowrun.repository.FlowRunExecutorCallRepository;
import org.myweb.flowmat.domain.flowrun.repository.FlowRunRepository;
import org.myweb.flowmat.domain.flowrun.repository.FlowRunStepAttemptRepository;
import org.myweb.flowmat.domain.flowrun.repository.FlowRunStepRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.workflow.application.publicapi.WorkflowProductionQuery;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * A run's result as a file (docs/domain/run-result-export.md, ADR-079 decision 8 "실행 결과 출력"): what went in and came
 * out of each step, why it failed if it did, and what reproduces it (revision, pack and executor versions, run id, when
 * the file was made). Read access only; nothing is written.
 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class FlowRunResultExportService {
    static final String FORMAT = "flowmat.run-result";
    static final int FORMAT_VERSION = 1;

    private final FlowRunRepository runs;
    private final FlowRunStepRepository steps;
    private final FlowRunStepAttemptRepository attempts;
    private final FlowRunEventRepository events;
    private final FlowRunExecutorCallRepository calls;
    private final WorkflowProductionQuery workflow;
    private final ProjectAccess access;
    private final ObjectMapper mapper;

    public JsonNode export(String runId) {
        FlowRun run = runs.findById(runId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectReadAccess(run.getProjectId());
        WorkflowProductionQuery.Revision revision = workflow.findRevision(run.getWorkflowRevisionId(), run.getWorkflowId())
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        JsonNode snapshot = read(revision.snapshotJson());
        Map<String, String> names = new HashMap<>();
        for (JsonNode process : snapshot.path("processes")) {
            names.put(process.path("processId").asText(), process.path("processName").asText(null));
        }

        ObjectNode root = mapper.createObjectNode();
        root.put("format", FORMAT);
        root.put("formatVersion", FORMAT_VERSION);
        root.put("generatedAt", OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS).toString());

        ObjectNode reproduction = root.putObject("reproduction");
        reproduction.put("flowRunId", run.getFlowRunId());
        reproduction.put("workflowId", run.getWorkflowId());
        reproduction.put("workflowRevisionId", run.getWorkflowRevisionId());
        reproduction.put("revisionNo", revision.revisionNo());
        ArrayNode packs = reproduction.putArray("domainPacks");
        for (JsonNode pack : snapshot.path("domainPacks")) {
            packs.addObject().put("packId", pack.path("packId").asText()).put("version", pack.path("version").asText());
        }
        ArrayNode executors = reproduction.putArray("executors");
        for (JsonNode pin : snapshot.path("nodeExecutors")) {
            executors.addObject().put("processId", pin.path("processId").asText())
                .put("executorId", pin.path("executorId").asText())
                .put("executorVersion", pin.path("executorVersion").asText());
        }

        ObjectNode summary = root.putObject("run");
        summary.put("status", run.getStatus());
        summary.put("runType", run.getRunType());
        summary.put("executionMode", run.getExecutionMode());
        summary.put("startedAt", time(run.getStartedAt()));
        summary.put("endedAt", time(run.getEndedAt()));
        summary.set("input", readOrNull(run.getInputPayload()));
        summary.set("output", readOrNull(run.getOutputPayload()));
        // Nodes a loop's pass limit kept from another pass: the run ended without converging (ADR-086 decision 2).
        Set<String> limited = new LinkedHashSet<>();
        events.findLoopLimits(List.of(runId)).forEach(limit -> limited.add(limit.getNodeId()));
        summary.put("loopLimitReached", !limited.isEmpty());
        ArrayNode limitNodes = summary.putArray("loopLimitNodes");
        limited.forEach(id -> limitNodes.addObject().put("nodeId", id).put("nodeName", names.get(id)));

        List<FlowRunStep> runSteps = steps.findAllByFlowRunIdOrderBySequenceNoAsc(runId);
        Map<String, FlowRunExecutorCall> lastCall = new HashMap<>();
        for (FlowRunExecutorCall call : calls.findAllByFlowRunIdOrderByStartedAtAscCallIdAsc(runId)) {
            lastCall.put(call.getStepId(), call);
        }
        ArrayNode stepNodes = root.putArray("steps");
        for (FlowRunStep step : runSteps) {
            ObjectNode node = stepNodes.addObject();
            node.put("sequenceNo", step.getSequenceNo());
            node.put("stepId", step.getStepId());
            node.put("nodeId", step.getNodeId());
            node.put("nodeName", names.get(step.getNodeId()));
            node.put("status", step.getStatus());
            node.put("startedAt", time(step.getStartedAt()));
            node.put("endedAt", time(step.getEndedAt()));
            node.set("input", readOrNull(step.getInputSnapshot()));
            node.set("output", readOrNull(step.getOutputSnapshot()));
            node.put("errorCode", step.getErrorCode());
            node.put("errorMessage", step.getErrorMessage());
            node.put("attempts", attempts.findAllByStepIdOrderByAttemptNoAsc(step.getStepId()).size());
            FlowRunExecutorCall call = lastCall.get(step.getStepId());
            if (call == null) {
                node.putNull("executorCall");
            } else {
                node.putObject("executorCall").put("callId", call.getCallId()).put("requestId", call.getRequestId())
                    .put("executorId", call.getExecutorId()).put("executorVersion", call.getExecutorVersion())
                    .put("status", call.getStatus());
            }
        }
        root.set("failure", failure(runId, runSteps, names));
        return root;
    }

    /**
     * Why the run failed: the run_failed event's code and message, pointed at the step that failed with them. When the
     * run is still going but a step failed (waiting to retry, or skipped), that step. Null when nothing failed.
     */
    private JsonNode failure(String runId, List<FlowRunStep> runSteps, Map<String, String> names) {
        JsonNode payload = null;
        for (FlowRunEvent event : events.findAllByFlowRunIdOrderByOccurredAtAscEventIdAsc(runId)) {
            if ("run_failed".equals(event.getEventType())) payload = readOrNull(event.getPayloadJson());
        }
        FlowRunStep failed = null;
        for (FlowRunStep step : runSteps) {
            if (step.getErrorCode() != null && (payload == null
                || step.getErrorCode().equals(payload.path("errorCode").asText(null)))) failed = step;
        }
        if (payload == null && failed == null) return NullNode.getInstance();
        ObjectNode failure = mapper.createObjectNode();
        failure.put("errorCode", payload != null ? payload.path("errorCode").asText(null) : failed.getErrorCode());
        failure.put("errorMessage", payload != null && payload.hasNonNull("errorMessage")
            ? payload.path("errorMessage").asText() : failed == null ? null : failed.getErrorMessage());
        failure.put("stepId", failed == null ? null : failed.getStepId());
        failure.put("nodeId", failed == null ? null : failed.getNodeId());
        failure.put("nodeName", failed == null ? null : names.get(failed.getNodeId()));
        return failure;
    }

    private static String time(OffsetDateTime value) {
        return value == null ? null : value.toString();
    }

    private JsonNode readOrNull(String value) {
        return value == null ? NullNode.getInstance() : read(value);
    }

    private JsonNode read(String value) {
        try {
            return mapper.reader().with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS)
                .without(JsonNodeFeature.STRIP_TRAILING_BIGDECIMAL_ZEROES).readTree(value);
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("Stored JSON is invalid.", exception);
        }
    }
}
