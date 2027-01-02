package org.myweb.flowmat.domain.sales.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import lombok.Getter;
import lombok.Setter;

/**
 * How much of one sales order line left from one stock record, with the item, price, place and LOT number as they were (ADR-054
 * decision 1). Its id is the reference of the stock issue it made.
 */
@Getter
@Setter
@Entity
@Table(name = "sales_shipment_line")
public class SalesShipmentLine {
    @Id
    private String lineId;
    private String shipmentId;
    private int lineNo;
    private String orderLineId;
    private String itemId;
    @Column(length = 50)
    private String itemCode;
    @Column(length = 100)
    private String itemName;
    /** What the customer called the item when this was written (ADR-119); empty when no code was kept. */
    @Column(length = 50)
    private String customerItemCode;
    @Column(length = 100)
    private String customerItemName;
    @Column(length = 30)
    private String unitCode;
    private String inventoryId;
    private String lotId;
    @Column(length = 100)
    private String lotNo;
    @Column(length = 100)
    private String location;
    private BigDecimal quantity;
    private BigDecimal unitPrice;
    /** The order line's reservation on this record it took from, if any, and how much (ADR-066 decision 3). */
    private String reservationId;
    private BigDecimal reservedQuantity = BigDecimal.ZERO;
}
