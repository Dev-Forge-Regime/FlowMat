package org.myweb.flowmat.domain.sales.application.publicapi;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;

/**
 * What sales still has to do, for the day's work list (docs/architecture/adr/ADR-111-today-work.md) and the cash forecast
 * (docs/architecture/adr/ADR-112-cash-forecast.md). No access check.
 */
public interface SalesDueQuery {

    /** The project's confirmed orders with a line due on or before the day and not shipped in full (ADR-120). */
    List<OrderDue> ordersDue(String projectId, LocalDate until);

    /** What is left of the project's confirmed orders, by order and the day it is due: an order whose lines are due on two days is there twice. */
    List<OrderLeft> ordersLeft(String projectId);

    /** The project's shipments that are not cancelled, by id. */
    Set<String> shippedIds(String projectId);

    /** {@code dueDate} is the earliest of the lines due; {@code value} is what is left to ship of those lines at the order's prices. */
    record OrderDue(String salesOrderId, String orderNumber, String partnerName, LocalDate dueDate, BigDecimal value) {
    }

    /** {@code dueDate} is null for lines no day was agreed for; {@code value} is what is left to ship of the lines due on it. */
    record OrderLeft(String salesOrderId, String partnerId, LocalDate dueDate, BigDecimal value) {
    }
}
