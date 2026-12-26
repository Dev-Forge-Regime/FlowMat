package org.myweb.flowmat.domain.billing.api.dto.request;

import java.util.List;

/** What a supplier's credit note for these lines would come to (ADR-107 decision 4). */
public record PurchaseCreditPreviewRequest(String invoiceId, List<PurchaseCreditNoteRequest.Line> lines) {
}
