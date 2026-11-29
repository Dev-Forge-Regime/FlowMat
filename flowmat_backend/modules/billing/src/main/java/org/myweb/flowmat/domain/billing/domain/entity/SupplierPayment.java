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

/** Money paid to one supplier (ADR-058, V150), in whole won. Recorded and cancelled, never changed. */
@Getter
@Setter
@Entity
@Table(name = "supplier_payment")
public class SupplierPayment {
    public static final String RECORDED = "recorded";
    public static final String CANCELLED = "cancelled";

    @Id
    private String paymentId;
    private String projectId;
    @Column(length = 20)
    private String paymentNumber;
    @Column(length = 20)
    private String status;
    private String partnerId;
    @Column(length = 100)
    private String partnerName;
    private LocalDate paidOn;
    private BigDecimal amount;
    /** bank_transfer, cash, card, bill, offset (settled without money, such as a return credit) or other. */
    @Column(length = 20)
    private String method;
    @Column(length = 100)
    private String reference;
    @Column(length = 500)
    private String note;
    @Column(length = 100)
    private String requestId;
    private String createdBy;
    private OffsetDateTime createdAt;
    private String cancelledBy;
    private OffsetDateTime cancelledAt;
    @Column(length = 500)
    private String cancelReason;
}
