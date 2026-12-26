package org.myweb.flowmat.domain.billing.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/** Money a supplier gave back out of one payment (ADR-107 decision 9). Cancelled, never changed. */
@Getter
@Setter
@Entity
@Table(name = "supplier_refund")
public class SupplierRefund {
    public static final String RECORDED = "recorded";
    public static final String CANCELLED = "cancelled";

    @Id
    private String refundId;
    private String projectId;
    private String paymentId;
    @Column(length = 20)
    private String refundNumber;
    @Column(length = 20)
    private String status;
    private LocalDate refundedOn;
    private String partnerId;
    @Column(length = 100)
    private String partnerName;
    private BigDecimal amount;
    /** bank_transfer, cash or other. */
    @Column(length = 20)
    private String method;
    @Column(length = 500)
    private String reason;
    @Column(length = 100)
    private String requestId;
    private String createdBy;
    private OffsetDateTime createdAt;
    private String cancelledBy;
    private OffsetDateTime cancelledAt;
    @Column(length = 500)
    private String cancelReason;

    public boolean recorded() {
        return RECORDED.equals(status);
    }
}
