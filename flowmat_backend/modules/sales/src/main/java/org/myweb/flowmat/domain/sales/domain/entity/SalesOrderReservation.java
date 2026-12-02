package org.myweb.flowmat.domain.sales.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/**
 * Stock of one record held for one sales order line (docs/architecture/adr/ADR-066-sales-order-reservations.md), with the place
 * and LOT number as they were. Its id is the reference of the reserve and release movements it made; what it still holds is what
 * it reserved less what shipments took and what was released.
 */
@Getter
@Setter
@Entity
@Table(name = "sales_order_reservation")
public class SalesOrderReservation {
    @Id
    private String reservationId;
    private String projectId;
    private String salesOrderId;
    private String orderLineId;
    private String itemId;
    private String inventoryId;
    private String lotId;
    @Column(length = 100)
    private String lotNo;
    @Column(length = 100)
    private String location;
    private BigDecimal reservedQuantity;
    private BigDecimal shippedQuantity;
    private BigDecimal releasedQuantity;
    private String createdBy;
    private OffsetDateTime createdAt;
    private OffsetDateTime updatedAt;

    /** What the reservation still holds. */
    public BigDecimal held() {
        return reservedQuantity.subtract(shippedQuantity).subtract(releasedQuantity);
    }
}
