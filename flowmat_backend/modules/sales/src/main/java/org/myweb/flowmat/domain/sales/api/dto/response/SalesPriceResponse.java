package org.myweb.flowmat.domain.sales.api.dto.response;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

/** A customer's price for an item (docs/architecture/adr/ADR-072-customer-prices.md), with the item as it is now. */
public record SalesPriceResponse(String priceId, String projectId, String partnerId, String itemId, String itemCode, String itemName,
                                 String unitCode, BigDecimal unitPrice, String note, long version, String createdBy,
                                 OffsetDateTime createdAt, String updatedBy, OffsetDateTime updatedAt) {
}
