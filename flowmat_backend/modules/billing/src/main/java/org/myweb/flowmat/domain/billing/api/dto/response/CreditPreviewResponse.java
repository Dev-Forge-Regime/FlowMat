package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * A credit note before it is issued (docs/architecture/adr/ADR-092-payment-release.md): its amounts, what is still owed, how much
 * more than that it takes, and the payments that would be taken off the invoice to make room, the latest received first.
 * {@code releasable} is false when what is on the invoice does not cover the shortfall (a write-off, say).
 */
public record CreditPreviewResponse(BigDecimal supplyAmount, BigDecimal taxAmount, BigDecimal totalAmount, BigDecimal owed,
                                    BigDecimal shortfall, boolean releasable, List<Release> releases) {
    public record Release(String paymentId, String paymentNumber, LocalDate receivedOn, BigDecimal onInvoice, BigDecimal amount) {
    }
}
