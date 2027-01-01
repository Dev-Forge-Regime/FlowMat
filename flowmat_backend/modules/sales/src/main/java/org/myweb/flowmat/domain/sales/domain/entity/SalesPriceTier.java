package org.myweb.flowmat.domain.sales.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/** A customer's unit price for an item from a quantity on, for a period (docs/architecture/adr/ADR-109-sales-price-tiers.md, V192). */
@Getter
@Setter
@Entity
@Table(name = "sales_price_tier")
public class SalesPriceTier {
    @Id
    private String tierId;
    private String projectId;
    private String partnerId;
    private String itemId;
    /** The line quantity it starts at, that quantity included. */
    private BigDecimal minQuantity;
    /** The first and last order dates it holds on; no last day when validTo is null. */
    private LocalDate validFrom;
    private LocalDate validTo;
    private BigDecimal unitPrice;
    @Column(length = 500)
    private String note;
    private long version;
    private String createdBy;
    private OffsetDateTime createdAt;
    private String updatedBy;
    private OffsetDateTime updatedAt;

    public boolean holdsOn(LocalDate day) {
        return !day.isBefore(validFrom) && (validTo == null || !day.isAfter(validTo));
    }
}
