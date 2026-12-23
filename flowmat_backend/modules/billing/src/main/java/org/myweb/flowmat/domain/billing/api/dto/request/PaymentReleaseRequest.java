package org.myweb.flowmat.domain.billing.api.dto.request;

import java.math.BigDecimal;

/**
 * Takes a payment's money back off one invoice (docs/architecture/adr/ADR-092-payment-release.md).
 *
 * @param amount    whole won; left out, all of the payment that is on the invoice
 * @param requestId the screen's id for this request; sent again, it releases nothing more
 */
public record PaymentReleaseRequest(String invoiceId, BigDecimal amount, String requestId) {
}
