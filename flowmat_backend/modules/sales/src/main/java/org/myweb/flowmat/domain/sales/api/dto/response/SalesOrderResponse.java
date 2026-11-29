package org.myweb.flowmat.domain.sales.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

/** A quote or sales order (docs/architecture/adr/ADR-053-sales-orders.md); its value is the sum of its lines' values. */
public record SalesOrderResponse(String salesOrderId, String projectId, String orderNumber, String status, String partnerId,
                                 String partnerName, String customerReference, LocalDate orderDate, LocalDate dueDate, String note,
                                 BigDecimal orderValue, List<SalesOrderLineResponse> lines, long version, String createdBy,
                                 OffsetDateTime createdAt, String updatedBy, OffsetDateTime updatedAt, String confirmedBy,
                                 OffsetDateTime confirmedAt, String cancelledBy, OffsetDateTime cancelledAt, String cancelReason) {
}
