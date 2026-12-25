package org.myweb.flowmat.domain.purchasing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * An item's prices on orders placed (docs/domain/purchasing.md PO49): by supplier, the cheapest last price first, and the last
 * ten, newest first. Dates are the project's.
 */
public record PurchaseItemPricesResponse(List<SupplierPrice> suppliers, List<PricePoint> history) {

    /** @param orders lines with a price for the item */
    public record SupplierPrice(String supplierName, BigDecimal lastPrice, LocalDate lastDate, String lastOrder, BigDecimal lowestPrice,
                                int orders) {
    }

    public record PricePoint(LocalDate date, String supplierName, String orderNumber, BigDecimal unitPrice) {
    }
}
