package org.myweb.flowmat.domain.sales.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;

/** A customer's price from a quantity on, for a period (ADR-109), with the item as it is now. */
public record SalesPriceTierResponse(String tierId, String projectId, String partnerId, String itemId, String itemCode, String itemName,
                                     String unitCode, BigDecimal minQuantity, LocalDate validFrom, LocalDate validTo,
                                     BigDecimal unitPrice, String note, long version, String createdBy, OffsetDateTime createdAt,
                                     String updatedBy, OffsetDateTime updatedAt) {
}
