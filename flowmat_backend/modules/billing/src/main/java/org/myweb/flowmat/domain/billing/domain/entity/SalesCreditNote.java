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

/**
 * What customer returns take off one issued sales invoice (docs/architecture/adr/ADR-070-sales-credit-notes.md), in whole won and
 * positive. Cancelled, never changed.
 */
@Getter
@Setter
@Entity
@Table(name = "sales_credit_note")
public class SalesCreditNote {
    public static final String ISSUED = "issued";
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
    private BigDecimal supplyAmount;
    private BigDecimal taxAmount;
    private BigDecimal totalAmount;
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
