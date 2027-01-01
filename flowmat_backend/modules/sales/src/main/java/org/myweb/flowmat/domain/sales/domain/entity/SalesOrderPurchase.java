package org.myweb.flowmat.domain.sales.domain.entity;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/** An item bought for a sales order, as it was asked for (docs/architecture/adr/ADR-115-purchase-from-order.md, V195). Never changed. */
@Getter
@Setter
@Entity
@Table(name = "sales_order_purchase")
public class SalesOrderPurchase {
    @Id
    private String linkId;
    private String projectId;
    private String salesOrderId;
    /** The request that made it; the same one sent again buys nothing more. */
    private String requestId;
    private String purchaseOrderId;
    private String supplierId;
    private String itemId;
    private BigDecimal quantity;
    private String createdBy;
    private OffsetDateTime createdAt;
}
