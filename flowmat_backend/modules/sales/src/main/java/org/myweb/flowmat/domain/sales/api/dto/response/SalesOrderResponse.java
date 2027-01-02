package org.myweb.flowmat.domain.sales.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

/**
 * A quote or sales order (docs/architecture/adr/ADR-053-sales-orders.md); its value is the sum of its lines' values. Shipping is
 * none, partial or full, from the shipments that are not cancelled (ADR-054 decision 7). A closed order says who closed it, when and
 * why (ADR-067). One confirmed over its customer's credit limit says who did, when and why (ADR-071).
 * Its date changes are the due dates moved after it was confirmed, newest first (ADR-120).
 */
public record SalesOrderResponse(String salesOrderId, String projectId, String orderNumber, String status, String partnerId,
                                 String partnerName, String customerReference, LocalDate orderDate, LocalDate dueDate, String note,
                                 BigDecimal orderValue, List<SalesOrderLineResponse> lines, long version, String createdBy,
                                 OffsetDateTime createdAt, String updatedBy, OffsetDateTime updatedAt, String confirmedBy,
                                 OffsetDateTime confirmedAt, String cancelledBy, OffsetDateTime cancelledAt, String cancelReason,
                                 String shipping, String closedBy, OffsetDateTime closedAt, String closeReason,
                                 String creditOverrideBy, OffsetDateTime creditOverrideAt, String creditOverrideReason,
                                 List<SalesOrderDateChangeResponse> dateChanges) {
}
