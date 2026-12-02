package org.myweb.flowmat.domain.sales.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * What each line of a confirmed order can still hold and the stock it can hold (ADR-066 decision 2): records of its item that a
 * shipment could take, the LOTs its own work orders made first, then earliest expiry first; picks fill what is left in that order.
 */
public record ReservationOptionsResponse(String salesOrderId, String orderNumber, List<OrderLine> lines) {

    public record OrderLine(String orderLineId, int lineNo, String itemId, String itemCode, String itemName, String unitCode,
                            BigDecimal orderedQuantity, BigDecimal shippedQuantity, BigDecimal heldQuantity, BigDecimal leftToReserve,
                            List<Stock> stock, List<ShippingOptionsResponse.Pick> suggested) {
    }

    /** {@code madeForLine}: its LOT came out of a work order made for this line (ADR-055). */
    public record Stock(String inventoryId, String location, String lotId, String lotNo, LocalDate expiryDate,
                        BigDecimal availableQuantity, boolean madeForLine) {
    }
}
