package org.myweb.flowmat.domain.purchasing.api.dto.response;

import java.math.BigDecimal;
import java.util.List;

/**
 * What a project's purchase orders say of its suppliers (docs/domain/purchasing.md PO24, PO41, PO44, PO48, PO49), added up over
 * every order. Suppliers are matched ignoring case, under the name on their newest order.
 *
 * @param anyDelivery whether there is any delivery to tell of over all time, whatever the period
 * @param anySpend    whether anything was ordered at all, whatever the period
 * @param pricedItems the items with a price on an order placed, by code
 */
public record SupplierPurchaseSummaryResponse(boolean anyDelivery, boolean anySpend, List<Delivery> delivery, List<Spend> spend,
                                              List<Credit> credits, List<PricedItem> pricedItems) {

    /**
     * @param onTimeFirst   in by the order's date before any change
     * @param onTimeLast    in by the date it has now
     * @param lateNow       still being received past its date, today's whatever the period
     * @param lateArrivals  in after the last date, {@code daysLate} days in all
     */
    public record Delivery(String supplierName, int received, int onTimeFirst, int onTimeLast, int lateNow, int linesReceived,
                           int linesOnTime, int lateArrivals, long daysLate) {
    }

    /** @param unpriced lines without a price, left out of the values */
    public record Spend(String supplierName, int orders, BigDecimal ordered, BigDecimal received, BigDecimal returned, int unpriced) {
    }

    /**
     * @param returns  returns with something still owed
     * @param unpriced of those, returns on lines without a price, left out of {@code due}
     */
    public record Credit(String supplierName, int returns, BigDecimal due, int unpriced) {
    }

    public record PricedItem(String itemId, String itemCode) {
    }
}
