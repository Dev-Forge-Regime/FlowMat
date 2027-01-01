package org.myweb.flowmat.domain.sales.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * What a sales order is short of and what was bought for it (docs/architecture/adr/ADR-115-purchase-from-order.md).
 * {@code bought} counts the items bought so far; send it back as {@code seen}. {@code items} is empty unless the order is confirmed.
 */
public record OrderPurchasesResponse(String salesOrderId, String orderNumber, String status, int bought, List<Item> items,
                                     List<Purchase> purchases) {

    /**
     * {@code need} is left to ship less what is held and what the order's work orders will make. Of it {@code fromStock} is free
     * stock and {@code fromPurchases} comes from purchases on their way or drafted; {@code toBuy} is the rest. What was
     * bought for the order serves it first; the rest serves orders due sooner first. {@code undatedPurchases} is what the whole project has on order of the item late or with no day. The
     * supplier is the usual one, null without one.
     */
    public record Item(String itemId, String itemCode, String itemName, String unitCode, BigDecimal need, BigDecimal fromStock,
                       BigDecimal fromPurchases, BigDecimal toBuy, BigDecimal undatedPurchases, String supplierId, String supplierName,
                       BigDecimal unitPrice) {
    }

    /**
     * An item bought for the order, as its purchase order is now. {@code askedQuantity} is what was asked for the order;
     * {@code quantity} and {@code receivedQuantity} are the purchase order's, null when the item was taken off it.
     */
    public record Purchase(String purchaseOrderId, String orderNumber, String supplierName, String status, String itemId, String itemCode,
                           BigDecimal askedQuantity, BigDecimal quantity, BigDecimal receivedQuantity, LocalDate expectedDate) {
    }
}
