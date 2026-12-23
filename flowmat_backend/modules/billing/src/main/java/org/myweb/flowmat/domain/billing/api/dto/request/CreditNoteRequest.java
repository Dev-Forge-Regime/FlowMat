package org.myweb.flowmat.domain.billing.api.dto.request;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * A credit note that takes customer returns off an issued invoice (docs/architecture/adr/ADR-070-sales-credit-notes.md).
 *
 * @param requestId the screen's id for this request; sent again, it answers the credit note it already issued
 * @param releases  payments to take off the invoice first, when the credit is more than is still owed (ADR-092); they add up to
 *                  exactly the difference, as the preview gave it
 */
public record CreditNoteRequest(String invoiceId, List<String> returnIds, LocalDate issueDate, String reason, String requestId,
                                List<Release> releases) {
    public record Release(String paymentId, BigDecimal amount) {
    }
}
