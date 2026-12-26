package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;

/** Money a supplier gave back out of one payment (ADR-107 decision 9). */
public record SupplierRefundResponse(String refundId, String projectId, String refundNumber, String status, String paymentId,
                                     String paymentNumber, LocalDate refundedOn, String partnerId, String partnerName,
                                     BigDecimal amount, String method, String reason, String createdBy, OffsetDateTime createdAt,
                                     String cancelledBy, OffsetDateTime cancelledAt, String cancelReason) {
}
