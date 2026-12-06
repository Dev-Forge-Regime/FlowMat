package org.myweb.flowmat.global.outbox;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import java.util.UUID;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** One event in the outbox (docs/architecture/adr/ADR-080-outbox-events.md decision 1), written with the change it describes. */
@Entity
@Table(name = "outbox_event")
@Getter
@Setter
public class OutboxEvent {
    public static final String PENDING = "pending";
    public static final String DELIVERED = "delivered";
    public static final String FAILED = "failed";

    @Id
    private UUID eventId;
    private String eventType;
    private int schemaVersion;
    private String source;
    private String organizationId;
    private String projectId;
    private String aggregateId;
    private long aggregateVersion;
    private String correlationId;
    private String causationId;
    private OffsetDateTime occurredAt;
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb")
    private String payload;
    private String status = PENDING;
    private int attempts;
    private OffsetDateTime nextAttemptAt;
    private String lastError;
    private OffsetDateTime deliveredAt;
}
