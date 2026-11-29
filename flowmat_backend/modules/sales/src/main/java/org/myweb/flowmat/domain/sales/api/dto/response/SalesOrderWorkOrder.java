package org.myweb.flowmat.domain.sales.api.dto.response;

import java.math.BigDecimal;

/** A work order made for a sales order line (docs/architecture/adr/ADR-055-order-to-plan.md decision 4). */
public record SalesOrderWorkOrder(String workOrderId, String workOrderNumber, String status, BigDecimal targetQuantity) {
}
