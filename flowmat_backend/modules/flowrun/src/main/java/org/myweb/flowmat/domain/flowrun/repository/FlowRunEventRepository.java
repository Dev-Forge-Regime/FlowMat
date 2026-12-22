package org.myweb.flowmat.domain.flowrun.repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.flowrun.domain.entity.FlowRunEvent;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface FlowRunEventRepository extends JpaRepository<FlowRunEvent, String> {
    List<FlowRunEvent> findAllByFlowRunIdOrderByOccurredAtAscEventIdAsc(String flowRunId);
    /** The step's latest event of a type. */
    Optional<FlowRunEvent> findFirstByStepIdAndEventTypeOrderByOccurredAtDescEventIdDesc(String stepId, String eventType);

    /** The nodes whose loop limit kept a connection from going on (ADR-045 decision 3), by run, in the order it happened. */
    @Query(nativeQuery = true, value = "select flow_run_id as flowRunId, payload_json ->> 'targetNodeId' as nodeId"
        + " from flow_run_event where flow_run_id in (:runIds) and event_type = 'connection_filtered'"
        + " and payload_json ->> 'reason' = 'loop_limit' order by occurred_at, event_id")
    List<LoopLimit> findLoopLimits(@Param("runIds") Collection<String> runIds);

    interface LoopLimit {
        String getFlowRunId();
        String getNodeId();
    }
}
