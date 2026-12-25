package org.myweb.flowmat.domain.billing.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/** One closing or reopening of a receipt no invoice is waited for (ADR-106, V182). Never changed. */
@Getter
@Setter
@Entity
@Table(name = "unbilled_receipt_close")
public class UnbilledReceiptClose {
    public static final String CLOSE = "close";
    public static final String REOPEN = "reopen";

    @Id
    private String closeId;
    private String projectId;
    private String receiptId;
    private int seq;
    @Column(length = 10)
    private String action;
    @Column(length = 500)
    private String reason;
    @Column(length = 100)
    private String requestId;
    private String actedBy;
    private OffsetDateTime actedAt;
}
