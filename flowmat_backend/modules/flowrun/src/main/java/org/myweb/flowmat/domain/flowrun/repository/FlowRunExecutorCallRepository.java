package org.myweb.flowmat.domain.flowrun.repository;

import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.flowrun.domain.entity.FlowRunExecutorCall;
import org.springframework.data.jpa.repository.JpaRepository;

public interface FlowRunExecutorCallRepository extends JpaRepository<FlowRunExecutorCall, String> {
    Optional<FlowRunExecutorCall> findByStepIdAndRequestId(String stepId, String requestId);
    Optional<FlowRunExecutorCall> findByAttemptId(String attemptId);
    Optional<FlowRunExecutorCall> findFirstByStepIdAndStatusIn(String stepId, List<String> statuses);
    List<FlowRunExecutorCall> findAllByStepIdOrderByStartedAtAscCallIdAsc(String stepId);
    List<FlowRunExecutorCall> findAllByFlowRunIdOrderByStartedAtAscCallIdAsc(String flowRunId);
}
