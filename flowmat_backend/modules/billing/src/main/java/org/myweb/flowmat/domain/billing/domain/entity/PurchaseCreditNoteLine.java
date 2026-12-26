package org.myweb.flowmat.domain.billing.domain.entity;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import lombok.Getter;
import lombok.Setter;

/** What a supplier's credit note takes off one line of its invoice (ADR-107 decision 2). */
@Getter
@Setter
@Entity
@Table(name = "purchase_credit_note_line")
public class PurchaseCreditNoteLine {
    @Id
    private String lineId;
    private String creditNoteId;
    private String invoiceLineId;
    private int lineNo;
    private BigDecimal supplyAmount;
}
