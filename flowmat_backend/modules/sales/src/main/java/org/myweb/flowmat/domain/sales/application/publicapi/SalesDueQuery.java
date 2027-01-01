package org.myweb.flowmat.domain.sales.application.publicapi;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;

/** What sales still has to do, for the day's work list (docs/architecture/adr/ADR-111-today-work.md). No access check. */
public interface SalesDueQuery {

    /** The project's confirmed orders due on or before the day with a line not shipped in full. */
    List<OrderDue> ordersDue(String projectId, LocalDate until);

    /** The project's shipments that are not cancelled, by id. */
    Set<String> shippedIds(String projectId);

    /** {@code value} is what is left to ship at the order's prices. */
    record OrderDue(String salesOrderId, String orderNumber, String partnerName, LocalDate dueDate, BigDecimal value) {
    }
}
