package org.myweb.flowmat.domain.billing.api.dto.request;

import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * Money a supplier gave back out of one payment (docs/architecture/adr/ADR-107-purchase-credit-notes.md decision 9).
 *
 * @param amount    whole won, more than 0 and at most what of the payment is on no invoice; null for all of that
 * @param method    bank_transfer, cash or other
 * @param requestId the screen's id for this request; sent again, it answers the refund it already recorded
 */
public record SupplierRefundRequest(String paymentId, LocalDate refundedOn, BigDecimal amount, String method, String reason,
                                    String requestId) {
}
