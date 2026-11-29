package org.myweb.flowmat.domain.billing.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import lombok.Getter;
import lombok.Setter;

/** One receipt on a purchase invoice, at its order line's price (ADR-058 decision 3). */
@Getter
@Setter
@Entity
@Table(name = "purchase_invoice_line")
public class PurchaseInvoiceLine {
    @Id
    private String lineId;
    private String invoiceId;
    private int lineNo;
    private String receiptId;
    private String purchaseOrderId;
    @Column(length = 30)
    private String orderNumber;
    private String itemId;
    @Column(length = 50)
    private String itemCode;
    @Column(length = 100)
    private String itemName;
    @Column(length = 30)
    private String unitCode;
    private BigDecimal quantity;
    private BigDecimal unitPrice;
    private BigDecimal supplyAmount;
}
