package org.myweb.flowmat.domain.billing.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import lombok.Getter;
import lombok.Setter;

/** One shipped line on an invoice, with its supply amount in whole won (ADR-056 decision 4). */
@Getter
@Setter
@Entity
@Table(name = "sales_invoice_line")
public class SalesInvoiceLine {
    @Id
    private String lineId;
    private String invoiceId;
    private int lineNo;
    private String shipmentId;
    @Column(length = 20)
    private String shipmentNumber;
    private String shipmentLineId;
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
    private BigDecimal quantity;
    private BigDecimal unitPrice;
    private BigDecimal supplyAmount;
}
