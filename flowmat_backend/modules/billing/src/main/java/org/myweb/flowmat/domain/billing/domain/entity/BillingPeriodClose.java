package org.myweb.flowmat.domain.billing.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/** One closing or reopening of months (docs/architecture/adr/ADR-102-month-close.md, V179). Never changed. */
@Getter
@Setter
@Entity
@Table(name = "billing_period_close")
public class BillingPeriodClose {
    public static final String CLOSE = "close";
    public static final String REOPEN = "reopen";

    @Id
    private String closeId;
    private String projectId;
    private int seq;
    @Column(length = 10)
    private String action;
    /** The first day of the last closed month; null when no month is closed. */
    private LocalDate closedThrough;
    @Column(length = 500)
    private String reason;
    @Column(length = 100)
    private String requestId;
    private String actedBy;
    private OffsetDateTime actedAt;
}
