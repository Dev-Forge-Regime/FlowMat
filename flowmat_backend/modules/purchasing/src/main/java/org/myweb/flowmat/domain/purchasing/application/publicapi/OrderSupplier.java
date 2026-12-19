package org.myweb.flowmat.domain.purchasing.application.publicapi;

import java.util.Locale;

/**
 * Whether a purchase order is from a supplier (docs/domain/purchasing.md PO20a): an order that keeps the supplier's partner id is
 * from that partner only, whatever either is called now; an older order kept by its name only is from the supplier of that name,
 * ignoring case and the spaces around it.
 */
public final class OrderSupplier {
    private OrderSupplier() {
    }

    /**
     * @param orderSupplierId   the id the order keeps; null when it keeps only the name
     * @param orderSupplierName the name the order keeps
     * @param supplierId        the supplier's partner id
     * @param supplierName      the supplier's name now
     */
    public static boolean isFrom(String orderSupplierId, String orderSupplierName, String supplierId, String supplierName) {
        if (orderSupplierId != null) {
            return orderSupplierId.equals(supplierId);
        }
        return orderSupplierName != null && supplierName != null
            && orderSupplierName.trim().toLowerCase(Locale.ROOT).equals(supplierName.trim().toLowerCase(Locale.ROOT));
    }
}
