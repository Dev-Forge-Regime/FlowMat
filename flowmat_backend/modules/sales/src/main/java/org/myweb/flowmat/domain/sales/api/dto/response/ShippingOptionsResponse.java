package org.myweb.flowmat.domain.sales.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * What is left to ship of a confirmed order and the stock it can leave from (ADR-054 decision 4): for each order line, the stock
 * records of its item that can be issued, earliest expiry first, and picks that cover what is left in that order.
 */
public record ShippingOptionsResponse(String salesOrderId, String orderNumber, List<OrderLine> lines) {

    public record OrderLine(String orderLineId, int lineNo, String itemId, String itemCode, String itemName, String unitCode,
                            BigDecimal orderedQuantity, BigDecimal shippedQuantity, BigDecimal remainingQuantity,
                            List<Stock> stock, List<Pick> suggested) {
    }

    public record Stock(String inventoryId, String location, String lotId, String lotNo, LocalDate expiryDate,
                        BigDecimal availableQuantity) {
    }

    public record Pick(String inventoryId, BigDecimal quantity) {
    }
}
