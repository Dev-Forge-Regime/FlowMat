package org.myweb.flowmat.domain.billing.api.dto.response;

/** Whether a receipt is closed now (ADR-106); reason is null when it is not. */
public record UnbilledStateResponse(String receiptId, boolean closed, String reason) {
}
