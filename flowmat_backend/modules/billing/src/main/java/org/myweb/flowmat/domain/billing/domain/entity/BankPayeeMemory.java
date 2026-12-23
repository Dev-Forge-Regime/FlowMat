package org.myweb.flowmat.domain.billing.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/** A payee name a person tied to a supplier (ADR-097). The name can be a person's: it is not logged. */
@Getter
@Setter
@Entity
@Table(name = "bank_payee_memory")
public class BankPayeeMemory {
    @Id
    private String memoryId;
    private String projectId;
    /** The name as withdrawals are compared: without company marks, spaces or punctuation. */
    @Column(length = 200)
    private String payeeKey;
    /** The name as the statement last wrote it. */
    @Column(length = 200)
    private String payeeName;
    private String partnerId;
    private String updatedBy;
    private OffsetDateTime updatedAt;
}
