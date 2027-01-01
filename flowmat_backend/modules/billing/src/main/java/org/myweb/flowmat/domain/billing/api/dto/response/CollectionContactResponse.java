package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;

/** One time a customer was asked for money past due (docs/architecture/adr/ADR-113-overdue-follow-up.md). */
public record CollectionContactResponse(String contactId, String projectId, String partnerId, LocalDate contactedOn, String method,
                                        String note, BigDecimal pastDueAmount, LocalDate promisedOn, BigDecimal promisedAmount,
                                        String createdBy, OffsetDateTime createdAt, String cancelledBy, OffsetDateTime cancelledAt,
                                        String cancelReason) {
}
