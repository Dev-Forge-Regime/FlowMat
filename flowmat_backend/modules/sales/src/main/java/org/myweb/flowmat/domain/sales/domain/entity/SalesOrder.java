package org.myweb.flowmat.domain.sales.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/**
 * A quote that becomes a confirmed sales order under the same number (docs/architecture/adr/ADR-053-sales-orders.md, V145). The
 * customer is a partner kept by id, with the name it had.
 */
@Getter
@Setter
@Entity
@Table(name = "sales_order")
public class SalesOrder {
    public static final String QUOTE = "quote";
    public static final String CONFIRMED = "confirmed";
    /** Confirmed, then closed with the rest of it given up (ADR-067); it can be reopened. */
    public static final String CLOSED = "closed";
    public static final String CANCELLED = "cancelled";

    @Id
    private String salesOrderId;
    private String projectId;
    /** SO-0001 onwards in the project; kept when the quote is confirmed. */
    @Column(length = 20)
    private String orderNumber;
    @Column(length = 20)
    private String status;
    private String partnerId;
    @Column(length = 100)
    private String partnerName;
    /** The customer's own order number. */
    @Column(length = 50)
    private String customerReference;
    private LocalDate orderDate;
    private LocalDate dueDate;
    @Column(length = 500)
    private String note;
    /** One up with every change. */
    private long version;
    private String createdBy;
    private OffsetDateTime createdAt;
    private String updatedBy;
    private OffsetDateTime updatedAt;
    private String confirmedBy;
    private OffsetDateTime confirmedAt;
    private String cancelledBy;
    private OffsetDateTime cancelledAt;
    @Column(length = 500)
    private String cancelReason;
    private String closedBy;
    private OffsetDateTime closedAt;
    @Column(length = 500)
    private String closeReason;
    /** Who confirmed it over the customer's credit limit, when and why (ADR-071); empty when it was not over. */
    private String creditOverrideBy;
    private OffsetDateTime creditOverrideAt;
    @Column(length = 500)
    private String creditOverrideReason;
}
