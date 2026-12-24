package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * What was received from one supplier and is on no purchase invoice yet (ADR-101). It is in no payable balance. supplyAmount is the
 * sum, before tax, of the receipts whose order line has a price; unpricedCount receipts are left out of it. partnerId is null when the
 * order names no partner of the project, and partnerName too when it names no one. receipts holds the oldest 50 only; receiptCount,
 * supplyAmount, unpricedCount and oldestReceivedOn are of all of them.
 */
public record UnbilledSupplierResponse(String partnerId, String partnerName, int receiptCount, BigDecimal supplyAmount,
                                       int unpricedCount, LocalDate oldestReceivedOn, List<PurchaseCandidateResponse> receipts) {
}
