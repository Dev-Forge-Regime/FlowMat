package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

/**
 * A supplier's return credit and how much of it offsets can still use (docs/architecture/adr/ADR-068-return-credit-offset.md):
 * the credit that stands in whole won, less what offset payments that are not cancelled used.
 */
public record CreditOptionResponse(String returnId, String purchaseOrderId, String orderNumber, String itemId, String lotNo,
                                   BigDecimal returnedQuantity, String creditNote, OffsetDateTime creditedAt, BigDecimal creditAmount,
                                   BigDecimal usedAmount, BigDecimal leftAmount) {
}
