package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

/**
 * A customer's payment and the invoices it is on (ADR-057). allocated counts the live allocations; unapplied is what is left, 0 for a
 * cancelled payment. A cancelled payment's allocations are listed with live false. refunded is what live refunds gave back (ADR-076),
 * already taken off unapplied.
 */
public record CustomerPaymentResponse(String paymentId, String projectId, String paymentNumber, String status, String partnerId,
                                      String partnerName, LocalDate receivedOn, BigDecimal amount, BigDecimal allocated,
                                      BigDecimal unapplied, String method, String reference, String note, List<Allocation> allocations,
                                      String createdBy, OffsetDateTime createdAt, String cancelledBy, OffsetDateTime cancelledAt,
                                      String cancelReason, BigDecimal refunded) {

    public record Allocation(String allocationId, String invoiceId, String invoiceNumber, BigDecimal amount, boolean live,
                             OffsetDateTime createdAt) {
    }
}
