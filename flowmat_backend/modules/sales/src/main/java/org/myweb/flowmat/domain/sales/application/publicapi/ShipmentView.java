package org.myweb.flowmat.domain.sales.application.publicapi;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** What billing may know of a shipment: who received what at what price, and when (ADR-056 decision 3). */
public record ShipmentView(String shipmentId, String projectId, String shipmentNumber, String status, String salesOrderId,
                           String orderNumber, String partnerId, String partnerName, String customerReference, LocalDate shippedOn,
                           List<Line> lines) {

    /** One shipped line: the item as it was and its order line's unit price, and what the customer called it then (ADR-119), if kept. */
    public record Line(String lineId, int lineNo, String itemId, String itemCode, String itemName, String unitCode,
                       BigDecimal quantity, BigDecimal unitPrice, String customerItemCode, String customerItemName) {
    }

    public boolean shipped() {
        return "shipped".equals(status);
    }
}
