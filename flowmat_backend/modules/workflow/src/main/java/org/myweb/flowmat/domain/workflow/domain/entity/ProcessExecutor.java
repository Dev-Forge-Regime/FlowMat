package org.myweb.flowmat.domain.workflow.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** A draft node's built-in executor and settings (docs/architecture/adr/ADR-082-node-executor-spi.md decision 4). */
@Getter
@Setter
@Entity
@Table(name = "process_executor")
public class ProcessExecutor {
    @Id
    private String processId;
    @Column(length = 100)
    private String executorId;
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb")
    private String configJson;
    private long version;
    private String updatedBy;
    private OffsetDateTime updatedAt;
}
