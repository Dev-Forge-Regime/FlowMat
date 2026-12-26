package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

/**
 * A payment to a supplier and the purchase invoices it is on (ADR-058). allocated counts the live allocations; unapplied is
 * what is left, 0 for a cancelled payment, and refunded what the supplier gave back of it (ADR-107). A cancelled payment's allocations are listed with live false. credits are the return
 * credits an offset used (ADR-068), live false once the payment is cancelled.
 */
public record SupplierPaymentResponse(String paymentId, String projectId, String paymentNumber, String status, String partnerId,
                                      String partnerName, LocalDate paidOn, BigDecimal amount, BigDecimal allocated,
                                      BigDecimal unapplied, String method, String reference, String note, List<Allocation> allocations,
                                      String createdBy, OffsetDateTime createdAt, String cancelledBy, OffsetDateTime cancelledAt,
                                      String cancelReason, List<CreditUse> credits, BigDecimal refunded) {

    public record CreditUse(String returnId, String orderNumber, String creditNote, BigDecimal amount, boolean live) {
    }

    public record Allocation(String allocationId, String invoiceId, String invoiceNumber, BigDecimal amount, boolean live,
                             OffsetDateTime createdAt) {
    }
}
