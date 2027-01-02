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

/** A supplier's invoice for receipts, as recorded (ADR-058, V150): whole won, the supplier's details as they were. Cancelled, never changed. */
@Getter
@Setter
@Entity
@Table(name = "purchase_invoice")
public class PurchaseInvoice {
    public static final String RECORDED = "recorded";
    public static final String CANCELLED = "cancelled";

    @Id
    private String invoiceId;
    private String projectId;
    @Column(length = 20)
    private String invoiceNumber;
    @Column(length = 20)
    private String status;
    @Column(length = 20)
    private String taxType;
    private LocalDate issueDate;
    private LocalDate dueDate;
    private String partnerId;
    @Column(length = 100)
    private String partnerName;
    @Column(length = 10)
    private String partnerBusinessNumber;
    /** The supplier's own number for it; null when not given. */
    @Column(length = 50)
    private String supplierInvoiceNumber;
    private BigDecimal supplyAmount;
    private BigDecimal taxAmount;
    private BigDecimal totalAmount;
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
    /** What was owed to the supplier before the company moved in (ADR-126): no lines, and in no purchase or tax figure. */
    private boolean opening;
}
