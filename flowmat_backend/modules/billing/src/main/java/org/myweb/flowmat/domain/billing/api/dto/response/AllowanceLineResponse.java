package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;

/** An invoice line and how much of its supply amount a credit note can still take off (ADR-094). */
public record AllowanceLineResponse(String invoiceLineId, int lineNo, String shipmentNumber, String itemCode, String itemName,
                                    String unitCode, BigDecimal quantity, BigDecimal unitPrice, BigDecimal supplyAmount,
                                    BigDecimal creditedSupply, BigDecimal leftSupply) {
}
