package org.myweb.flowmat.domain.billing.api.dto.request;

import java.time.LocalDate;
import java.util.List;

/**
 * A credit note that takes customer returns off an issued invoice (docs/architecture/adr/ADR-070-sales-credit-notes.md).
 *
 * @param requestId the screen's id for this request; sent again, it answers the credit note it already issued
 */
public record CreditNoteRequest(String invoiceId, List<String> returnIds, LocalDate issueDate, String reason, String requestId) {
}
