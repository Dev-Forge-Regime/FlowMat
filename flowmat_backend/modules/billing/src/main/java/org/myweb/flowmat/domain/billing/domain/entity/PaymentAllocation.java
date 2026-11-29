package org.myweb.flowmat.domain.billing.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/** Part of a payment put on one invoice (ADR-057 decision 2). Released, not removed, when its payment is cancelled. */
@Getter
@Setter
@Entity
@Table(name = "payment_allocation")
public class PaymentAllocation {
    @Id
    private String allocationId;
    private String projectId;
    private String paymentId;
    private String invoiceId;
    private BigDecimal amount;
    /** The record or apply request that made it. */
    @Column(length = 100)
    private String requestId;
    private String createdBy;
    private OffsetDateTime createdAt;
    private OffsetDateTime releasedAt;

    public boolean live() {
        return releasedAt == null;
    }
}
