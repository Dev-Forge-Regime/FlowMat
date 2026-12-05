package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;

/** 대손 처리 한 건(docs/architecture/adr/ADR-075-bad-debt.md). */
public record WriteOffResponse(String writeOffId, String projectId, String writeOffNumber, String status, String invoiceId,
                               String invoiceNumber, LocalDate writtenOffOn, String partnerId, String partnerName, BigDecimal amount,
                               String reason, String createdBy, OffsetDateTime createdAt, String cancelledBy,
                               OffsetDateTime cancelledAt, String cancelReason) {
}
