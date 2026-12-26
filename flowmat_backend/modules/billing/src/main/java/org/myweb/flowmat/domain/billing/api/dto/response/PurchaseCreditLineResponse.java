package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;

/** One line of a purchase invoice with what recorded credit notes already took off it (ADR-107 decision 2). */
public record PurchaseCreditLineResponse(String lineId, int lineNo, String orderNumber, String itemCode, String itemName,
                                         String unitCode, BigDecimal quantity, BigDecimal unitPrice, BigDecimal supplyAmount,
                                         BigDecimal creditedAmount, BigDecimal leftAmount) {
}
