package org.myweb.flowmat.domain.flowrun.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** One call of a node's executor for one attempt (docs/architecture/adr/ADR-082-node-executor-spi.md decision 3). */
@Getter
@Setter
@Entity
@Table(name = "flow_run_executor_call")
public class FlowRunExecutorCall {
    @Id private String callId;
    private String flowRunId;
    private String stepId;
    private String attemptId;
    private String requestId;
    private String claimToken;
    private String executorId;
    private String executorVersion;
    private String status;
    private String jobId;
    private String errorCode;
    private String errorMessage;
    @JdbcTypeCode(SqlTypes.JSON) @Column(columnDefinition = "jsonb") private String outputJson;
    private String requestedBy;
    private OffsetDateTime startedAt;
    private OffsetDateTime deadlineAt;
    private OffsetDateTime endedAt;

    @Override public String toString() { return "FlowRunExecutorCall[callId=" + callId + ", status=" + status + "]"; }
}
