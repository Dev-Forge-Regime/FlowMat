package org.myweb.flowmat.domain.sales.application.publicapi;

import java.time.LocalDate;
import java.util.Optional;

/**
 * Sales order lines as demands production can be planned for (docs/architecture/adr/ADR-055-order-to-plan.md decision 3).
 */
public interface OrderLineDemandQuery {

    /** The line if it is on a confirmed order of the project. Empty otherwise. */
    Optional<OrderLineDemand> findOpen(String projectId, String orderLineId);

    /** {@code label} names the line on a work order, such as {@code SO-0001 line 2}. */
    record OrderLineDemand(String orderLineId, String itemId, String label, LocalDate dueDate) {
    }
}
