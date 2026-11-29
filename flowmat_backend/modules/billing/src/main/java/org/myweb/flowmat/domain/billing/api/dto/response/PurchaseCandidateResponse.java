package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * A receipt from the supplier on no recorded purchase invoice yet (ADR-058 decision 2). supplyAmount is null, and the receipt cannot
 * be chosen, when its order line has no price. returnedOnLine is what went back on the same order line so far.
 */
public record PurchaseCandidateResponse(String receiptId, String purchaseOrderId, String orderNumber, int lineNo, String itemCode,
                                        String itemName, String unitCode, BigDecimal quantity, BigDecimal unitPrice,
                                        BigDecimal supplyAmount, String lotNo, LocalDate receivedOn, BigDecimal returnedOnLine) {
}
