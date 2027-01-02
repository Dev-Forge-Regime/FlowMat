package org.myweb.flowmat.domain.purchasing.domain.entity;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import lombok.Getter;
import lombok.Setter;

/** The part of a cost a receipt bears, in whole won; a cost's shares add up to it (ADR-117, V196). */
@Getter
@Setter
@Entity
@Table(name = "purchase_cost_share")
public class PurchaseCostShare {
    @Id
    private String shareId;
    private String costId;
    private String receiptId;
    private BigDecimal amount;
}
