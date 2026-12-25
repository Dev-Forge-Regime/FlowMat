package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * A receipt from the supplier on no recorded purchase invoice yet (ADR-058 decision 2). supplyAmount is null, and the receipt cannot
 * be chosen, when its order line has no price. returnedOnLine is what went back on the same order line so far, replacementOnLine
 * how much of that is to be replaced there. closedReason says why no invoice is waited for it (ADR-106), null when it is not
 * closed.
 */
public record PurchaseCandidateResponse(String receiptId, String purchaseOrderId, String orderNumber, int lineNo, String itemCode,
                                        String itemName, String unitCode, BigDecimal quantity, BigDecimal unitPrice,
                                        BigDecimal supplyAmount, String lotNo, LocalDate receivedOn, BigDecimal returnedOnLine,
                                        BigDecimal replacementOnLine, String closedReason) {
}
