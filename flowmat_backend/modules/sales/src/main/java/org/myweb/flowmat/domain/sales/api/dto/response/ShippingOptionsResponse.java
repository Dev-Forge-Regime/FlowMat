package org.myweb.flowmat.domain.sales.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * What is left to ship of a confirmed order and the stock it can leave from (ADR-054 decision 4): for each order line, the stock
 * records of its item that can be issued, those the line holds first (ADR-066), then earliest expiry, and picks that cover what
 * is left in that order.
 */
public record ShippingOptionsResponse(String salesOrderId, String orderNumber, List<OrderLine> lines) {

    public record OrderLine(String orderLineId, int lineNo, String itemId, String itemCode, String itemName, String unitCode,
                            BigDecimal orderedQuantity, BigDecimal shippedQuantity, BigDecimal remainingQuantity,
                            List<Stock> stock, List<Pick> suggested) {
    }

    /**
     * {@code availableQuantity}: what this line can take from the record, its own reservation there ({@code heldForLine},
     * ADR-066) included; stock other lines or work orders hold is not.
     */
    public record Stock(String inventoryId, String location, String lotId, String lotNo, LocalDate expiryDate,
                        BigDecimal availableQuantity, BigDecimal heldForLine) {
    }

    public record Pick(String inventoryId, BigDecimal quantity) {
    }
}
