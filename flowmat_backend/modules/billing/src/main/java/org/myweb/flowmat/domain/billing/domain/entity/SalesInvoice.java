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
 * A sales invoice for one customer's shipments (ADR-056, V148): whole won, with both sides' registered details as they were when
 * it was issued. Cancelled, never changed.
 */
@Getter
@Setter
@Entity
@Table(name = "sales_invoice")
public class SalesInvoice {
    public static final String ISSUED = "issued";
    public static final String CANCELLED = "cancelled";

    @Id
    private String invoiceId;
    private String projectId;
    @Column(length = 20)
    private String invoiceNumber;
    @Column(length = 20)
    private String status;
    /** taxable (10%), zero_rated or exempt. */
    @Column(length = 20)
    private String taxType;
    private LocalDate issueDate;
    private LocalDate dueDate;
    private String partnerId;
    @Column(length = 100)
    private String partnerName;
    @Column(length = 10)
    private String partnerBusinessNumber;
    @Column(length = 50)
    private String partnerRepresentative;
    @Column(length = 200)
    private String partnerAddress;
    @Column(length = 100)
    private String companyName;
    @Column(length = 10)
    private String companyBusinessNumber;
    @Column(length = 50)
    private String companyRepresentative;
    @Column(length = 200)
    private String companyAddress;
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
    /** What the customer owed before the company moved in (ADR-126): no lines, and in no sales or tax figure. */
    private boolean opening;
    /** The number of the old document an opening balance is for. */
    @Column(length = 50)
    private String openingReference;
}
