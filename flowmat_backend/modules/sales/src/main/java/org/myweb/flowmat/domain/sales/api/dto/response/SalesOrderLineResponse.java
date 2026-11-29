package org.myweb.flowmat.domain.sales.api.dto.response;

import java.math.BigDecimal;

/** A line of a sales order; its value is the quantity times the unit price. */
public record SalesOrderLineResponse(String lineId, int lineNo, String itemId, String itemCode, String itemName, String unitCode,
                                     BigDecimal quantity, BigDecimal unitPrice, BigDecimal lineValue, String note) {
}
