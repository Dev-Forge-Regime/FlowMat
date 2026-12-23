package org.myweb.flowmat.domain.sales.api.dto.response;

import java.math.BigDecimal;

/**
 * An open work order made for an order's line, to choose from when the order is cancelled or closed
 * (docs/architecture/adr/ADR-055-order-to-plan.md decision 7). {@code blockedBy} says why the reader cannot choose it:
 * {@code started} when production no longer cancels it in its state, {@code owner_only} when only the project owner may;
 * null when it can be chosen.
 */
public record SalesOrderOpenWorkOrder(int lineNo, String workOrderId, String workOrderNumber, String status, String itemCode,
                                      String itemName, String unitCode, BigDecimal targetQuantity, BigDecimal producedQuantity,
                                      String blockedBy) {
}
