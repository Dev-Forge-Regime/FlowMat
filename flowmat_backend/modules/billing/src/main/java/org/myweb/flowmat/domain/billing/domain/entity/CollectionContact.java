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

/** One time a customer was asked for money past due (docs/architecture/adr/ADR-113-overdue-follow-up.md, V194). Cancelled, never changed. */
@Getter
@Setter
@Entity
@Table(name = "collection_contact")
public class CollectionContact {
    @Id
    private String contactId;
    private String projectId;
    private String partnerId;
    private LocalDate contactedOn;
    @Column(length = 20)
    private String method;
    @Column(length = 500)
    private String note;
    /** What was past due when it was written down. */
    private BigDecimal pastDueAmount;
    private LocalDate promisedOn;
    private BigDecimal promisedAmount;
    @Column(length = 100)
    private String requestId;
    private String createdBy;
    private OffsetDateTime createdAt;
    private String cancelledBy;
    private OffsetDateTime cancelledAt;
    @Column(length = 500)
    private String cancelReason;

    public boolean live() {
        return cancelledAt == null;
    }
}
