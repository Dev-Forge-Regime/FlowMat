package org.myweb.flowmat.domain.purchasing.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/** Freight, duty or another cost of bought goods (docs/architecture/adr/ADR-117-purchase-extra-costs.md, V196). Cancelled, never changed. */
@Getter
@Setter
@Entity
@Table(name = "purchase_cost")
public class PurchaseCost {
    public static final String RECORDED = "recorded";
    public static final String CANCELLED = "cancelled";

    @Id
    private String costId;
    private String projectId;
    /** PC-0001, per project, never reused. */
    private String costNumber;
    private String requestId;
    private String kind;
    /** Who charges it. */
    @Column(length = 100)
    private String vendorName;
    private LocalDate incurredOn;
    /** In whole won, before tax. */
    private BigDecimal amount;
    /** value or quantity: what the amount is split by. */
    private String basis;
    @Column(length = 500)
    private String note;
    private String status;
    private String createdBy;
    private OffsetDateTime createdAt;
    private String cancelledBy;
    private OffsetDateTime cancelledAt;
    @Column(length = 500)
    private String cancelReason;
}
