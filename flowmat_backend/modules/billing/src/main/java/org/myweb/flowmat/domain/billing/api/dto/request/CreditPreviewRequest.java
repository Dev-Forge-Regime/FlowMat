package org.myweb.flowmat.domain.billing.api.dto.request;

import java.util.List;

/** What a credit note for these returns would come to, before it is issued (ADR-092). */
public record CreditPreviewRequest(String invoiceId, List<String> returnIds) {
}
