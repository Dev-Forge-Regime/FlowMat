package org.myweb.flowmat.domain.billing.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/** A depositor name a person tied to a customer (ADR-093). The name can be a person's: it is not logged. */
@Getter
@Setter
@Entity
@Table(name = "bank_depositor_memory")
public class BankDepositorMemory {
    @Id
    private String memoryId;
    private String projectId;
    /** The name as deposits are compared: without company marks, spaces or punctuation. */
    @Column(length = 200)
    private String depositorKey;
    /** The name as the statement last wrote it. */
    @Column(length = 200)
    private String depositorName;
    private String partnerId;
    private String updatedBy;
    private OffsetDateTime updatedAt;
}
