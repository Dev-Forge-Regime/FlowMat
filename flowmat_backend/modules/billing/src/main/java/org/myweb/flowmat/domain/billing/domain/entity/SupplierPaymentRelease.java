package org.myweb.flowmat.domain.billing.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/** Money paid to a supplier taken off one purchase invoice and left on its payment (ADR-092); never changed. */
@Getter
@Setter
@Entity
@Table(name = "supplier_payment_release")
public class SupplierPaymentRelease {
    @Id
    private String releaseId;
    private String projectId;
    private String paymentId;
    private String invoiceId;
    private BigDecimal amount;
    @Column(length = 100)
    private String requestId;
    private String createdBy;
    private OffsetDateTime createdAt;
}
