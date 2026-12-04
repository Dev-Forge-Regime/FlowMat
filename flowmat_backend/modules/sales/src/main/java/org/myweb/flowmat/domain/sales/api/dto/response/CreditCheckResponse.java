package org.myweb.flowmat.domain.sales.api.dto.response;

import java.math.BigDecimal;

/**
 * Where a quote would take its customer against the credit limit (docs/architecture/adr/ADR-071-credit-limit.md decision 3), in
 * whole won with tax: what the customer owes and will be invoiced for what was shipped, what is still to ship on its other confirmed
 * orders, and this order. The limit is null when the customer has none; then over is false.
 */
public record CreditCheckResponse(String salesOrderId, String partnerId, BigDecimal creditLimit, BigDecimal owed,
                                  BigDecimal openOrders, BigDecimal thisOrder, BigDecimal total, boolean over) {
}
