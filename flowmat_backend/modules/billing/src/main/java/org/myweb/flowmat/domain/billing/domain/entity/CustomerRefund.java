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

/** 입금 가운데 전표에 없는 돈을 고객에게 돌려준 것(docs/architecture/adr/ADR-076-customer-refunds.md, V163). 취소만 한다. */
@Getter
@Setter
@Entity
@Table(name = "customer_refund")
public class CustomerRefund {
    public static final String ISSUED = "issued";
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

    public boolean issued() {
        return ISSUED.equals(status);
    }
}
