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

/** A supplier's credit note taken off one recorded purchase invoice (ADR-107). Cancelled, never changed. */
@Getter
@Setter
@Entity
@Table(name = "purchase_credit_note")
public class PurchaseCreditNote {
    public static final String RECORDED = "recorded";
    public static final String CANCELLED = "cancelled";

    @Id
    private String creditNoteId;
    private String projectId;
    private String invoiceId;
    @Column(length = 20)
    private String creditNumber;
    @Column(length = 20)
    private String status;
    private LocalDate issueDate;
    private String partnerId;
    @Column(length = 100)
    private String partnerName;
    /** The supplier's own number for it; null when not given. */
    @Column(length = 50)
    private String supplierCreditNumber;
    private BigDecimal supplyAmount;
    private BigDecimal taxAmount;
    private BigDecimal totalAmount;
    @Column(length = 500)
    private String reason;
    /** Whether the invoice's receipts went back to being on no invoice (ADR-107 decision 5). */
    private boolean freesReceipts;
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
