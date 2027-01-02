package org.myweb.flowmat.domain.sales.api.dto.response;

import java.math.BigDecimal;
import java.util.List;

/** A line of a sales order; its value is the quantity times the unit price, and shipped is what has left (ADR-054);
 * the work orders are those made for it (ADR-055); the reservations are the stock it still holds (ADR-066);
 * the customer's code and name are those of when the quote was last saved (ADR-119). */
public record SalesOrderLineResponse(String lineId, int lineNo, String itemId, String itemCode, String itemName, String unitCode,
                                     BigDecimal quantity, BigDecimal unitPrice, BigDecimal lineValue, String note,
                                     BigDecimal shippedQuantity, List<SalesOrderWorkOrder> workOrders,
                                     BigDecimal reservedQuantity, List<SalesOrderReservationView> reservations,
                                     String customerItemCode, String customerItemName) {
}
