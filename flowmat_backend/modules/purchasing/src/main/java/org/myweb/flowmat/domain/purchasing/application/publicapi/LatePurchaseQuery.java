package org.myweb.flowmat.domain.purchasing.application.publicapi;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** Purchase orders that should have arrived, for the day's work list (docs/architecture/adr/ADR-111-today-work.md). No access check. */
public interface LatePurchaseQuery {

    /** The project's ordered purchase orders with something left that was expected before the day. */
    List<LatePurchase> late(String projectId, LocalDate day);

    /**
     * {@code expectedDate} is the earliest of the late lines, a line without one taking the order's. {@code value} is what is
     * late at the order's prices, without the {@code unpricedLines} that have none.
     */
    record LatePurchase(String purchaseOrderId, String orderNumber, String supplierName, LocalDate expectedDate, BigDecimal value,
                        int unpricedLines) {
    }
}
