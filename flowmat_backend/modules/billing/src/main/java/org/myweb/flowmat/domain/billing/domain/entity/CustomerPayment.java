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

/** Money received from one customer (ADR-057, V149), in whole won. Recorded and cancelled, never changed. */
@Getter
@Setter
@Entity
@Table(name = "customer_payment")
public class CustomerPayment {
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
    private LocalDate receivedOn;
    private BigDecimal amount;
    /** bank_transfer, cash, card, bill or other. */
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
