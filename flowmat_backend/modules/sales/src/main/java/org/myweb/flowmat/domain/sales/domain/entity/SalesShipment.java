package org.myweb.flowmat.domain.sales.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/** Lines of one confirmed sales order sent from stock (docs/architecture/adr/ADR-054-sales-shipments.md, V146). */
@Getter
@Setter
@Entity
@Table(name = "sales_shipment")
public class SalesShipment {
    public static final String SHIPPED = "shipped";
    public static final String CANCELLED = "cancelled";

    @Id
    private String shipmentId;
    private String projectId;
    private String salesOrderId;
    /** SH-0001 onwards in the project. */
    @Column(length = 20)
    private String shipmentNumber;
    @Column(length = 20)
    private String status;
    private LocalDate shippedOn;
    @Column(length = 500)
    private String note;
    /** The screen's id for the request; the same id answers the shipment it already made. */
    @Column(length = 100)
    private String requestId;
    private String createdBy;
    private OffsetDateTime createdAt;
    private String cancelledBy;
    private OffsetDateTime cancelledAt;
    @Column(length = 500)
    private String cancelReason;
    /** 여신 한도를 넘긴 고객에게 보낼 때 누가·언제·왜(ADR-074). */
    private String creditOverrideBy;
    private OffsetDateTime creditOverrideAt;
    @Column(length = 500)
    private String creditOverrideReason;
}
