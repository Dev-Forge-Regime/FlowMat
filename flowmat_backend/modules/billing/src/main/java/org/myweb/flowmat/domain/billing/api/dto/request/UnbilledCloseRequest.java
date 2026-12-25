package org.myweb.flowmat.domain.billing.api.dto.request;

/** Closes a receipt no invoice is waited for, saying why, or opens it again (ADR-106). A reopening needs no reason. */
public record UnbilledCloseRequest(String projectId, String reason, String requestId) {
}
