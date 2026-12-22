package org.myweb.flowmat.domain.flowrun.application;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.cfg.JsonNodeFeature;
import jakarta.annotation.PreDestroy;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.function.Supplier;
import org.myweb.flowmat.domain.flowrun.api.dto.request.FlowRunStepCompleteRequest;
import org.myweb.flowmat.domain.flowrun.api.dto.request.FlowRunStepFailRequest;
import org.myweb.flowmat.domain.flowrun.api.dto.response.FlowRunExecutorCallResponse;
import org.myweb.flowmat.domain.flowrun.domain.entity.FlowRun;
import org.myweb.flowmat.domain.flowrun.domain.entity.FlowRunExecutorCall;
import org.myweb.flowmat.domain.flowrun.domain.entity.FlowRunStep;
import org.myweb.flowmat.domain.flowrun.domain.entity.FlowRunStepAttempt;
import org.myweb.flowmat.domain.flowrun.repository.FlowRunExecutorCallRepository;
import org.myweb.flowmat.domain.flowrun.repository.FlowRunRepository;
import org.myweb.flowmat.domain.flowrun.repository.FlowRunStepAttemptRepository;
import org.myweb.flowmat.domain.flowrun.repository.FlowRunStepRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.workflow.application.publicapi.WorkflowProductionQuery;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorDescriptor;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorOutcome;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorRequest;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.NodeExecutor;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.NodeExecutors;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * The host side of the node executor SPI (docs/architecture/adr/ADR-082-node-executor-spi.md). A call is claimed and
 * committed, the executor runs with no transaction open, and its outcome is recorded before the step is told. The call
 * row is the evidence: a resend with the same requestId returns it, or looks up an accepted or unknown one, and never
 * runs the executor again.
 */
@Service
public class FlowRunExecutorService {
    static final List<String> OPEN = List.of("PENDING", "ACCEPTED", "OUTCOME_UNKNOWN");
    private static final int MAX_MESSAGE = 4000;

    private final FlowRunRepository runs;
    private final FlowRunStepRepository steps;
    private final FlowRunStepAttemptRepository attempts;
    private final FlowRunExecutorCallRepository calls;
    private final ProjectAccess access;
    private final WorkflowProductionQuery workflow;
    private final NodeExecutors executors;
    private final FlowRunStepService stepService;
    private final IdGenerator ids;
    private final ObjectMapper mapper;
    private final TransactionTemplate transaction;
    private final ExecutorService pool = Executors.newVirtualThreadPerTaskExecutor();

    public FlowRunExecutorService(FlowRunRepository runs, FlowRunStepRepository steps, FlowRunStepAttemptRepository attempts,
        FlowRunExecutorCallRepository calls, ProjectAccess access, WorkflowProductionQuery workflow, NodeExecutors executors,
        FlowRunStepService stepService, IdGenerator ids, ObjectMapper mapper, PlatformTransactionManager transactionManager) {
        this.runs = runs; this.steps = steps; this.attempts = attempts; this.calls = calls; this.access = access;
        this.workflow = workflow; this.executors = executors; this.stepService = stepService; this.ids = ids;
        this.mapper = mapper;
        this.transaction = new TransactionTemplate(transactionManager);
        this.transaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    @PreDestroy
    void close() {
        pool.shutdownNow();
    }

    /**
     * Runs the step's attempt through the executor its revision pinned. A requestId already used for this step returns
     * that call; if it was accepted or its outcome is unknown, the executor is asked about it instead.
     */
    public FlowRunExecutorCallResponse execute(String runId, String stepId, String requestId) {
        requireNoCallerTransaction();
        String key = requireRequestId(requestId);
        // Its own transaction, so a refused claim below does not undo the closing.
        transaction.executeWithoutResult(status -> closeInterrupted(runId, stepId));
        Claim claim = transaction.execute(status -> claim(runId, stepId, key));
        ExecutorOutcome outcome = switch (claim.action()) {
            case REPLAY -> null;
            case SEND -> call(claim, () -> claim.executor().execute(claim.request()));
            case LOOK_UP -> call(claim, () -> claim.executor().lookUp(claim.request(), claim.jobId()));
        };
        if (outcome == null) return transaction.execute(status -> response(calls.findById(claim.callId()).orElseThrow()));
        return record(runId, stepId, claim.callId(), outcome);
    }

    /** Cancels a call that was accepted or whose outcome is unknown, if its executor can. The step then fails, without retry. */
    public FlowRunExecutorCallResponse cancel(String runId, String stepId, String callId) {
        requireNoCallerTransaction();
        Claim claim = transaction.execute(status -> {
            FlowRun run = lockedRun(runId);
            access.requireProjectWriteAccess(run.getProjectId());
            FlowRunExecutorCall call = requireCall(runId, stepId, callId);
            if (!List.of("ACCEPTED", "OUTCOME_UNKNOWN").contains(call.getStatus())) {
                throw conflict("Only an accepted call or one of unknown outcome can be cancelled.");
            }
            return lookUpClaim(run, call);
        });
        NodeExecutor.CancelOutcome cancelled;
        try {
            cancelled = claim.executor().cancel(claim.request(), claim.jobId());
        } catch (RuntimeException failed) {
            cancelled = NodeExecutor.CancelOutcome.NOT_CANCELLABLE;
        }
        if (cancelled == NodeExecutor.CancelOutcome.NOT_CANCELLABLE) {
            throw conflict("The executor could not cancel this call; look it up again with its requestId.");
        }
        if (cancelled == NodeExecutor.CancelOutcome.ALREADY_FINISHED) {
            return record(runId, stepId, callId, call(claim, () -> claim.executor().lookUp(claim.request(), claim.jobId())));
        }
        return record(runId, stepId, callId, new Cancelled());
    }

    public List<FlowRunExecutorCallResponse> list(String runId, String stepId) {
        return transaction.execute(status -> {
            FlowRun run = runs.findById(runId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
            access.requireProjectReadAccess(run.getProjectId());
            requireStep(runId, stepId);
            return calls.findAllByStepIdOrderByStartedAtAscCallIdAsc(stepId).stream().map(this::response).toList();
        });
    }

    private Claim claim(String runId, String stepId, String requestId) {
        FlowRun run = lockedRun(runId);
        access.requireProjectWriteAccess(run.getProjectId());
        FlowRunStep step = requireStep(runId, stepId);
        var previous = calls.findByStepIdAndRequestId(stepId, requestId);
        if (previous.isPresent()) {
            FlowRunExecutorCall call = previous.get();
            if (List.of("ACCEPTED", "OUTCOME_UNKNOWN").contains(call.getStatus())) return lookUpClaim(run, call);
            return new Claim(Action.REPLAY, call.getCallId(), null, null, null, null);
        }
        // Another step of the node is another pass or arrival, with its own effect, so it takes its own requestId; a receiver
        // told to drop repeats of the key would drop this one too (ADR-086 decision 4). Both are under the run lock.
        if (calls.usedByAnotherStep(runId, step.getNodeId(), stepId, requestId)) {
            throw conflict("requestId " + requestId + " was used by an earlier pass of " + step.getNodeId()
                + "; send a new one for this pass.");
        }
        if (!"running".equals(run.getStatus())) throw conflict("Flow run has already ended.");
        if (run.getProductionRunId() != null || !"graph".equals(run.getExecutionMode())) {
            throw conflict("Only a graph run's steps run through executors.");
        }
        JsonNode snapshot = snapshot(run);
        JsonNode pin = pin(snapshot, step.getNodeId());
        NodeExecutor executor = pinned(pin);
        if (calls.findFirstByStepIdAndStatusIn(stepId, OPEN).isPresent()) {
            throw conflict("An earlier call of this step is pending, accepted or of unknown outcome; look it up with its"
                + " requestId or cancel it.");
        }
        if ("planned".equals(step.getStatus())) stepService.start(run, stepId);
        if (!"running".equals(step.getStatus())) throw conflict("Only a planned or running step can run its executor.");
        FlowRunStepAttempt attempt = attempts.findTopByStepIdOrderByAttemptNoDesc(stepId)
            .filter(value -> "running".equals(value.getStatus()))
            .orElseThrow(() -> conflict("Step has no running attempt."));
        if (calls.findByAttemptId(attempt.getAttemptId()).isPresent()) {
            throw conflict("This attempt already has an executor call; send its requestId again.");
        }
        OffsetDateTime now = now();
        FlowRunExecutorCall call = new FlowRunExecutorCall();
        call.setCallId(ids.generate());
        call.setClaimToken(ids.generate());
        call.setFlowRunId(runId);
        call.setStepId(stepId);
        call.setAttemptId(attempt.getAttemptId());
        call.setRequestId(requestId);
        call.setExecutorId(executor.descriptor().id());
        call.setExecutorVersion(executor.descriptor().version());
        call.setStatus("PENDING");
        call.setRequestedBy(access.requireCurrentUserId());
        call.setStartedAt(now);
        call.setDeadlineAt(now.plusSeconds(executor.descriptor().timeoutSeconds()));
        calls.saveAndFlush(call);
        ExecutorRequest request = new ExecutorRequest(run.getProjectId(), runId, stepId, attempt.getAttemptNo(), requestId,
            step.getNodeId(), pin.path("config"), read(step.getInputSnapshot()));
        return new Claim(Action.SEND, call.getCallId(), executor, request, null, executor.descriptor());
    }

    private Claim lookUpClaim(FlowRun run, FlowRunExecutorCall call) {
        FlowRunStep step = requireStep(run.getFlowRunId(), call.getStepId());
        JsonNode pin = pin(snapshot(run), step.getNodeId());
        NodeExecutor executor = pinned(pin);
        int attemptNo = attempts.findById(call.getAttemptId()).map(FlowRunStepAttempt::getAttemptNo).orElse(0);
        ExecutorRequest request = new ExecutorRequest(run.getProjectId(), run.getFlowRunId(), step.getStepId(), attemptNo,
            call.getRequestId(), step.getNodeId(), pin.path("config"), read(step.getInputSnapshot()));
        return new Claim(Action.LOOK_UP, call.getCallId(), executor, request, call.getJobId(), executor.descriptor());
    }

    /**
     * A pending call past its deadline was lost by the server (a restart between claim and record). Without side effects
     * it is safe to run again, so it fails as INTERRUPTED and the connection's retry policy applies; otherwise its
     * outcome is unknown (decision 3).
     */
    private void closeInterrupted(String runId, String stepId) {
        FlowRunExecutorCall stale = calls.findFirstByStepIdAndStatusIn(stepId, List.of("PENDING"))
            .filter(call -> call.getDeadlineAt().isBefore(now())).orElse(null);
        if (stale == null) return;
        FlowRun run = lockedRun(runId);
        access.requireProjectWriteAccess(run.getProjectId());
        FlowRunStep step = requireStep(runId, stepId);
        ExecutorDescriptor descriptor = executors.find(stale.getExecutorId(), stale.getExecutorVersion())
            .map(NodeExecutor::descriptor).orElse(null);
        calls.findById(stale.getCallId()).filter(call -> "PENDING".equals(call.getStatus()))
            .ifPresent(call -> {
                boolean safe = descriptor != null && descriptor.sideEffects() == ExecutorDescriptor.SideEffects.NONE;
                call.setStatus(safe ? "FAILED" : "OUTCOME_UNKNOWN");
                call.setErrorCode(safe ? "INTERRUPTED" : null);
                call.setErrorMessage("The server stopped before the call's result was recorded.");
                call.setEndedAt(safe ? now() : null);
                calls.saveAndFlush(call);
                if (safe) tellFailure(run, step.getStepId(), call, "INTERRUPTED", call.getErrorMessage(), true);
            });
    }

    /** Runs the executor with its time limit; what it throws or a timeout becomes an outcome by its side effects. */
    private ExecutorOutcome call(Claim claim, Supplier<ExecutorOutcome> work) {
        boolean safe = claim.descriptor().sideEffects() == ExecutorDescriptor.SideEffects.NONE;
        Future<ExecutorOutcome> future = pool.submit(work::get);
        try {
            ExecutorOutcome outcome = future.get(claim.descriptor().timeoutSeconds(), TimeUnit.SECONDS);
            return outcome != null ? outcome : unknownOrFailed(safe, "EXECUTOR_ERROR", "The executor returned nothing.");
        } catch (TimeoutException late) {
            future.cancel(true);
            return unknownOrFailed(safe, "TIMEOUT",
                "The executor did not answer within " + claim.descriptor().timeoutSeconds() + " seconds.");
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            future.cancel(true);
            return unknownOrFailed(safe, "INTERRUPTED", "The call was interrupted.");
        } catch (ExecutionException failed) {
            // The cause may hold input values; the message names only the kind of failure.
            return unknownOrFailed(safe, "EXECUTOR_ERROR",
                "The executor failed with " + failed.getCause().getClass().getSimpleName() + ".");
        }
    }

    private static ExecutorOutcome unknownOrFailed(boolean safe, String code, String message) {
        return safe ? new ExecutorOutcome.Failed(code, message, true) : new ExecutorOutcome.Unknown(message);
    }

    /** A cancellation the executor confirmed; not part of the SPI, which only answers whether it could. */
    private record Cancelled() { }

    private FlowRunExecutorCallResponse record(String runId, String stepId, String callId, Object outcome) {
        Boolean tell = transaction.execute(status -> {
            FlowRunExecutorCall call = calls.findById(callId).orElseThrow();
            if (!OPEN.contains(call.getStatus())) return false;
            OffsetDateTime now = now();
            switch (outcome) {
                case ExecutorOutcome.Succeeded succeeded -> {
                    call.setStatus("SUCCEEDED");
                    call.setOutputJson(write(succeeded.output() == null ? mapper.createObjectNode() : succeeded.output()));
                    call.setEndedAt(now);
                }
                case ExecutorOutcome.Failed failed -> {
                    call.setStatus("FAILED");
                    call.setErrorCode(code(failed.code()));
                    call.setErrorMessage(message(failed.message()));
                    call.setEndedAt(now);
                }
                case ExecutorOutcome.Accepted accepted -> {
                    if (accepted.jobId() == null || accepted.jobId().isBlank() || accepted.jobId().length() > 100) {
                        call.setStatus("OUTCOME_UNKNOWN");
                        call.setErrorMessage("The executor accepted the call without a usable job id.");
                    } else {
                        call.setStatus("ACCEPTED");
                        call.setJobId(accepted.jobId());
                    }
                }
                case ExecutorOutcome.Unknown unknown -> {
                    call.setStatus("OUTCOME_UNKNOWN");
                    call.setErrorMessage(message(unknown.reason()));
                }
                case Cancelled ignored -> {
                    call.setStatus("CANCELLED");
                    call.setErrorCode("CANCELLED");
                    call.setErrorMessage("Cancelled before it finished.");
                    call.setEndedAt(now);
                }
                default -> throw new IllegalStateException("Unknown executor outcome.");
            }
            calls.saveAndFlush(call);
            return List.of("SUCCEEDED", "FAILED", "CANCELLED").contains(call.getStatus());
        });
        if (Boolean.TRUE.equals(tell)) {
            boolean retryable = outcome instanceof ExecutorOutcome.Failed failed && failed.retryable();
            String refusal = null;
            try {
                // Each step change takes the run lock in its own transaction, never inside another one.
                transaction.executeWithoutResult(status -> {
                    FlowRun run = lockedRun(runId);
                    FlowRunExecutorCall call = calls.findById(callId).orElseThrow();
                    if (!"SUCCEEDED".equals(call.getStatus())) {
                        tellFailure(run, stepId, call, call.getErrorCode(), call.getErrorMessage(), retryable);
                    } else if (attemptStillRunning(run, call)) {
                        stepService.completeExecutor(run, stepId, new FlowRunStepCompleteRequest(read(call.getOutputJson()),
                            attemptNo(call)), call.getClaimToken());
                    }
                });
            } catch (BusinessException refused) {
                if (refused.getErrorCode() != ErrorCode.CONFLICT) throw refused;
                refusal = refused.getMessage();
            }
            if (refusal != null) {
                // The published ports refused the output; the same output would be refused again, so no retry.
                String reason = refusal;
                transaction.executeWithoutResult(status -> {
                    FlowRunExecutorCall call = calls.findById(callId).orElseThrow();
                    if ("SUCCEEDED".equals(call.getStatus())) {
                        tellFailure(lockedRun(runId), stepId, call, "OUTPUT_REJECTED", reason, false);
                    }
                });
            }
        }
        return transaction.execute(status -> response(calls.findById(callId).orElseThrow()));
    }

    /** Fails the call's attempt if the run and that attempt are still going; a step that moved on keeps its state. */
    private void tellFailure(FlowRun run, String stepId, FlowRunExecutorCall call, String code, String message,
        boolean retryable) {
        if (!attemptStillRunning(run, call)) return;
        stepService.failExecutor(run, stepId, new FlowRunStepFailRequest(code(code), message(message), attemptNo(call)),
            call.getClaimToken(), retryable);
    }

    private boolean attemptStillRunning(FlowRun run, FlowRunExecutorCall call) {
        return "running".equals(run.getStatus()) && attempts.findById(call.getAttemptId())
            .filter(attempt -> "running".equals(attempt.getStatus())).isPresent();
    }

    private int attemptNo(FlowRunExecutorCall call) {
        return attempts.findById(call.getAttemptId()).map(FlowRunStepAttempt::getAttemptNo).orElse(0);
    }

    private JsonNode pin(JsonNode snapshot, String nodeId) {
        for (JsonNode pin : snapshot.path("nodeExecutors")) {
            if (nodeId.equals(pin.path("processId").asText())) return pin;
        }
        throw conflict("This node has no executor in the run's revision.");
    }

    private NodeExecutor pinned(JsonNode pin) {
        String id = pin.path("executorId").asText();
        String version = pin.path("executorVersion").asText();
        return executors.find(id, version).orElseThrow(() -> conflict("Executor " + id + " " + version
            + ", pinned by the run's revision, is not on this server; publish a new revision to use the current one."));
    }

    private JsonNode snapshot(FlowRun run) {
        return workflow.findRevision(run.getWorkflowRevisionId(), run.getWorkflowId())
            .map(revision -> read(revision.snapshotJson()))
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    }

    private FlowRunExecutorCallResponse response(FlowRunExecutorCall call) {
        return new FlowRunExecutorCallResponse(call.getCallId(), call.getFlowRunId(), call.getStepId(), call.getAttemptId(),
            call.getRequestId(), call.getExecutorId(), call.getExecutorVersion(), call.getStatus(), call.getJobId(),
            call.getErrorCode(), call.getErrorMessage(), call.getOutputJson() == null ? null : read(call.getOutputJson()),
            call.getStartedAt(), call.getDeadlineAt(), call.getEndedAt());
    }

    private FlowRun lockedRun(String runId) {
        return runs.findLockedByFlowRunId(runId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    }

    private FlowRunStep requireStep(String runId, String stepId) {
        return steps.findByStepIdAndFlowRunId(stepId, runId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    }

    private FlowRunExecutorCall requireCall(String runId, String stepId, String callId) {
        return calls.findById(callId).filter(call -> runId.equals(call.getFlowRunId()) && stepId.equals(call.getStepId()))
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    }

    private static String requireRequestId(String requestId) {
        try {
            if (requestId != null && UUID.fromString(requestId).toString().equalsIgnoreCase(requestId)) {
                return requestId.toLowerCase(java.util.Locale.ROOT);
            }
        } catch (IllegalArgumentException ignored) {
            // Falls through to the 400 below.
        }
        throw new BusinessException(ErrorCode.BAD_REQUEST, "requestId must be a UUID.");
    }

    private static String code(String code) {
        String value = code == null || code.isBlank() ? "EXECUTOR_ERROR" : code.strip();
        return value.length() > 100 ? value.substring(0, 100) : value;
    }

    private static String message(String message) {
        if (message == null) return null;
        return message.length() > MAX_MESSAGE ? message.substring(0, MAX_MESSAGE) : message;
    }

    private JsonNode read(String value) {
        if (value == null) return mapper.createObjectNode();
        try {
            return mapper.reader().with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS)
                .without(JsonNodeFeature.STRIP_TRAILING_BIGDECIMAL_ZEROES).readTree(value);
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("Stored JSON is invalid.", exception);
        }
    }

    private String write(JsonNode value) {
        try {
            return mapper.writeValueAsString(value);
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("Executor output could not be saved.", exception);
        }
    }

    private static OffsetDateTime now() {
        return OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS);
    }

    private static void requireNoCallerTransaction() {
        if (TransactionSynchronizationManager.isActualTransactionActive()) {
            throw new IllegalStateException("An executor call cannot run within a caller transaction.");
        }
    }

    private static BusinessException conflict(String message) {
        return new BusinessException(ErrorCode.CONFLICT, message);
    }

    private enum Action { SEND, LOOK_UP, REPLAY }

    private record Claim(Action action, String callId, NodeExecutor executor, ExecutorRequest request, String jobId,
        ExecutorDescriptor descriptor) {
        @Override public String toString() { return "Claim[callId=" + callId + ", action=" + action + "]"; }
    }
}
