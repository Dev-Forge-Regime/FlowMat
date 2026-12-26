package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * What a supplier's credit note would come to (ADR-107 decision 4): the invoice's balance, how much more than that the credit note
 * is, and which payments would be taken off the invoice for it, the latest paid first.
 */
public record PurchaseCreditPreviewResponse(BigDecimal supplyAmount, BigDecimal taxAmount, BigDecimal totalAmount, BigDecimal owed,
                                            BigDecimal shortfall, boolean wholeInvoice, List<Release> releases) {

    public record Release(String paymentId, String paymentNumber, LocalDate paidOn, BigDecimal onInvoice, BigDecimal amount) {
    }
}
