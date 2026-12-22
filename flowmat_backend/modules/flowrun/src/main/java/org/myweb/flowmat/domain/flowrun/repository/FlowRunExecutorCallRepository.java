package org.myweb.flowmat.domain.flowrun.repository;

import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.flowrun.domain.entity.FlowRunExecutorCall;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface FlowRunExecutorCallRepository extends JpaRepository<FlowRunExecutorCall, String> {
    Optional<FlowRunExecutorCall> findByStepIdAndRequestId(String stepId, String requestId);
    Optional<FlowRunExecutorCall> findByAttemptId(String attemptId);
    Optional<FlowRunExecutorCall> findFirstByStepIdAndStatusIn(String stepId, List<String> statuses);
    List<FlowRunExecutorCall> findAllByStepIdOrderByStartedAtAscCallIdAsc(String stepId);
    List<FlowRunExecutorCall> findAllByFlowRunIdOrderByStartedAtAscCallIdAsc(String flowRunId);

    /** Whether a call of another step of the node in this run took the requestId (ADR-086 decision 4). */
    @Query("select count(call) > 0 from FlowRunExecutorCall call, FlowRunStep step where step.stepId = call.stepId"
        + " and call.flowRunId = :runId and step.nodeId = :nodeId and step.stepId <> :stepId"
        + " and call.requestId = :requestId")
    boolean usedByAnotherStep(@Param("runId") String runId, @Param("nodeId") String nodeId, @Param("stepId") String stepId,
        @Param("requestId") String requestId);
}
