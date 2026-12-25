package org.myweb.flowmat.domain.billing.api.dto.request;

import java.util.List;

/** Closes several receipts no invoice is waited for with one reason, all of them or none (ADR-106 decision 9). */
public record UnbilledCloseManyRequest(String projectId, List<String> receiptIds, String reason, String requestId) {
}
