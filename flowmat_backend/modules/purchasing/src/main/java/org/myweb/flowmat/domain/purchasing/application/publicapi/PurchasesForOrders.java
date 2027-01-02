package org.myweb.flowmat.domain.purchasing.application.publicapi;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Map;

/** What buying for a sales order needs to know of purchasing (docs/architecture/adr/ADR-115-purchase-from-order.md). No access check. */
public interface PurchasesForOrders {

    /** By item, what the project has on its way or about to be ordered; an item with none is left out. */
    Map<String, Supply> supply(String projectId, LocalDate today);

    /** By item, the active supplier it is usually bought from. */
    Map<String, UsualSupplier> usualSuppliers(String projectId, Collection<String> itemIds);

    /** These purchase orders of the project, with their lines as they are now. */
    List<Purchase> find(String projectId, Collection<String> purchaseOrderIds);

    /**
     * Drafts one purchase order from a listed supplier, checked as on the purchasing screen and needing project write access. A
     * line has the supplier's agreed price when it is the item's usual one.
     */
    String draft(String projectId, String supplierId, String note, List<PurchaseDraftCommand.Line> lines);

    /**
     * {@code ordered} is left to receive on ordered purchases, {@code drafted} on drafts. {@code undated} is the part of ordered
     * whose day is not given or has passed.
     */
    record Supply(BigDecimal ordered, BigDecimal drafted, BigDecimal undated) {
        public static final Supply NONE = new Supply(BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO);

        public BigDecimal total() {
            return ordered.add(drafted);
        }
    }

    /** {@code unitPrice} is null while not agreed. */
    record UsualSupplier(String supplierId, String supplierName, BigDecimal unitPrice) {
    }

    record Purchase(String purchaseOrderId, String orderNumber, String supplierName, String status, List<Line> lines) {
        /**
         * {@code left} is still to come as {@link Supply} counts it: 0 on a purchase that ended. {@code expectedDate} is the
         * line's, else the order's, else null.
         */
        public record Line(String itemId, BigDecimal quantity, BigDecimal receivedQuantity, BigDecimal left, LocalDate expectedDate) {
        }
    }
}
