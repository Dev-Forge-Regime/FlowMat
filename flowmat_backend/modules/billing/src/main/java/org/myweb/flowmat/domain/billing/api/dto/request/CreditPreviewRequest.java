package org.myweb.flowmat.domain.billing.api.dto.request;

import java.util.List;

/** What a credit note for these returns, or these price reductions (ADR-094), would come to, before it is issued (ADR-092). */
public record CreditPreviewRequest(String invoiceId, List<String> returnIds, List<CreditNoteRequest.Allowance> allowances) {
}
