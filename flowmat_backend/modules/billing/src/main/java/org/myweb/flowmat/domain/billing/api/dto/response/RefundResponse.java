package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;

/** 고객 환불 한 건(docs/architecture/adr/ADR-076-customer-refunds.md). */
public record RefundResponse(String refundId, String projectId, String refundNumber, String status, String paymentId,
                             String paymentNumber, LocalDate refundedOn, String partnerId, String partnerName, BigDecimal amount,
                             String method, String reason, String createdBy, OffsetDateTime createdAt, String cancelledBy,
                             OffsetDateTime cancelledAt, String cancelReason) {
}
