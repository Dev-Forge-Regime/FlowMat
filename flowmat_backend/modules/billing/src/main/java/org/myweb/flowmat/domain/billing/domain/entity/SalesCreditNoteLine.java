package org.myweb.flowmat.domain.billing.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import lombok.Getter;
import lombok.Setter;

/** One return on a credit note, at the invoice's unit price (ADR-070 decision 2). */
@Getter
@Setter
@Entity
@Table(name = "sales_credit_note_line")
public class SalesCreditNoteLine {
    @Id
    private String lineId;
    private String creditNoteId;
    private int lineNo;
    private String returnId;
    @Column(length = 20)
    private String returnNumber;
    private String shipmentLineId;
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
