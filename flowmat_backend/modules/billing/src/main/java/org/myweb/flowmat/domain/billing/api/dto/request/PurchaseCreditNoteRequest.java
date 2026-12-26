package org.myweb.flowmat.domain.billing.api.dto.request;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * A supplier's credit note taken off a recorded purchase invoice (docs/architecture/adr/ADR-107-purchase-credit-notes.md).
 *
 * @param supplierTotal   what the supplier's document says, checked against the total worked out; null not to check
 * @param credits         return credits (PO47) this credit note takes up, so no offset takes them again
 * @param releases        payments to take off the invoice first, when the credit note is more than is still owed; they add up to
 *                        exactly the difference, as the preview gave it
 * @param freeReceipts    true to let the invoice's receipts be billed again; only when every line is taken off in full
 * @param confirmSeparate true when an unused return credit on the same order and item is a different return
 * @param requestId       the screen's id for this request; sent again, it answers the credit note it already recorded
 */
public record PurchaseCreditNoteRequest(String invoiceId, LocalDate issueDate, String reason, String supplierCreditNumber,
                                        BigDecimal supplierTotal, List<Line> lines, List<CreditUseRequest> credits,
                                        List<Release> releases, Boolean freeReceipts, Boolean confirmSeparate, String requestId) {
    public record Line(String invoiceLineId, BigDecimal supplyAmount) {
    }

    public record Release(String paymentId, BigDecimal amount) {
    }
}
