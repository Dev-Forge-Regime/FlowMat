package org.myweb.flowmat.domain.billing.domain.entity;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import java.io.Serializable;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import lombok.AllArgsConstructor;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/** How much of one return credit (PO47) a supplier's credit note took up (ADR-107 decision 7). Released, not removed. */
@Getter
@Setter
@Entity
@Table(name = "purchase_credit_note_credit")
@IdClass(PurchaseCreditNoteCredit.Key.class)
public class PurchaseCreditNoteCredit {
    @Id
    private String creditNoteId;
    @Id
    private String returnId;
    private String projectId;
    private BigDecimal amount;
    private OffsetDateTime createdAt;
    private OffsetDateTime releasedAt;

    public boolean live() {
        return releasedAt == null;
    }

    @Getter
    @Setter
    @NoArgsConstructor
    @AllArgsConstructor
    @EqualsAndHashCode
    public static class Key implements Serializable {
        private String creditNoteId;
        private String returnId;
    }
}
