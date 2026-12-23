package org.myweb.flowmat.domain.billing.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import lombok.Getter;
import lombok.Setter;

/** What a credit note takes off one invoice line without anything coming back (ADR-094), in whole won of supply. */
@Getter
@Setter
@Entity
@Table(name = "sales_credit_note_allowance")
public class SalesCreditNoteAllowance {
    @Id
    private String lineId;
    private String creditNoteId;
    private int lineNo;
    private String invoiceLineId;
    private String shipmentLineId;
    private String itemId;
    @Column(length = 50)
    private String itemCode;
    @Column(length = 100)
    private String itemName;
    @Column(length = 30)
    private String unitCode;
    private BigDecimal supplyAmount;
}
