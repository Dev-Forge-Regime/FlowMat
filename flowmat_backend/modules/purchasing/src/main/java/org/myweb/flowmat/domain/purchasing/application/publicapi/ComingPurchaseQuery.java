package org.myweb.flowmat.domain.purchasing.application.publicapi;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** What is ordered of an item and still to come, for its projected stock (docs/architecture/adr/ADR-114-projected-stock.md). No access check. */
public interface ComingPurchaseQuery {

    /** The lines of the project's ordered purchase orders with something left of the item to receive. */
    List<ComingLine> coming(String projectId, String itemId);

    /** {@code expectedDate} is the line's, else the order's, else null; {@code quantity} is in the item's stock unit. */
    record ComingLine(String purchaseOrderId, String orderNumber, String supplierName, LocalDate expectedDate, BigDecimal quantity) {
    }
}
