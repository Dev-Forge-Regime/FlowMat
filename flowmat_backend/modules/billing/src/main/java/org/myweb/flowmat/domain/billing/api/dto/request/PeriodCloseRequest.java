package org.myweb.flowmat.domain.billing.api.dto.request;

/**
 * Closes through a month, or reopens back to one (ADR-102). throughMonth is like 2041-09: the last closed month afterwards; a
 * reopening leaves it out to open every month, and says why in reason.
 */
public record PeriodCloseRequest(String projectId, String throughMonth, String reason, String requestId) {
}
