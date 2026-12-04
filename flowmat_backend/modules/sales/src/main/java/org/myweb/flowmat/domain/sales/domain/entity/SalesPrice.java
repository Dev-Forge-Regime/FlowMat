package org.myweb.flowmat.domain.sales.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/** A customer's own unit price for an item (docs/architecture/adr/ADR-072-customer-prices.md, V160); one per customer and item. */
@Getter
@Setter
@Entity
@Table(name = "sales_price")
public class SalesPrice {
    @Id
    private String priceId;
    private String projectId;
    private String partnerId;
    private String itemId;
    /** At most ten whole digits and four decimals, 0 for a free item, as an order line's price (ADR-053 decision 3). */
    private BigDecimal unitPrice;
    @Column(length = 500)
    private String note;
    /** One up with every change; a change names the version it started from. */
    private long version;
    private String createdBy;
    private OffsetDateTime createdAt;
    private String updatedBy;
    private OffsetDateTime updatedAt;
}
