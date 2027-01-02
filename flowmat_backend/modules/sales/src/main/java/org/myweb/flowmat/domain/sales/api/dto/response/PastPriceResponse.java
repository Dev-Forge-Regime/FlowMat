package org.myweb.flowmat.domain.sales.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;

/** What a customer's confirmed order paid for an item (docs/architecture/adr/ADR-118-sales-reorder.md). */
public record PastPriceResponse(String itemId, String salesOrderId, String orderNumber, LocalDate orderDate, BigDecimal quantity,
                                String unitCode, BigDecimal unitPrice) {
}
