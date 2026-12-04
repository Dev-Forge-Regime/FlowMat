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

/**
 * How much of one return credit (PO47) an offset payment used, in whole won (docs/architecture/adr/ADR-068-return-credit-offset.md).
 * Released, not removed, when its payment is cancelled.
 */
@Getter
@Setter
@Entity
@Table(name = "supplier_payment_credit")
@IdClass(SupplierPaymentCredit.Key.class)
public class SupplierPaymentCredit {
    @Id
    private String paymentId;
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
        private String paymentId;
        private String returnId;
    }
}
