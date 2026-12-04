package org.myweb.flowmat.domain.sales.domain.entity;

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
 * Part of a shipment line the customer sent back (docs/architecture/adr/ADR-069-sales-returns.md), received into one stock record.
 * Its id is the reference of the receipt it made. {@code replaceYn} Y: the customer wants it again, so it is left to ship again.
 */
@Getter
@Setter
@Entity
@Table(name = "sales_return")
public class SalesReturn {
    public static final String RETURNED = "returned";
    public static final String CANCELLED = "cancelled";

    @Id
    private String returnId;
    private String projectId;
    private String salesOrderId;
    private String shipmentId;
    private String shipmentLineId;
    private String orderLineId;
    @Column(length = 20)
    private String returnNumber;
    @Column(length = 20)
    private String status;
    private String itemId;
    private String inventoryId;
    @Column(length = 100)
    private String lotNo;
    @Column(length = 100)
    private String location;
    private BigDecimal quantity;
    @Column(length = 1)
    private String replaceYn;
    private LocalDate returnedOn;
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

    public boolean live() {
        return RETURNED.equals(status);
    }

    public boolean replace() {
        return "Y".equals(replaceYn);
    }
}
