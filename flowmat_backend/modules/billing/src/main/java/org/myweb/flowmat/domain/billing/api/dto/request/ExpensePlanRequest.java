package org.myweb.flowmat.domain.billing.api.dto.request;

import java.math.BigDecimal;

/**
 * Money expected to go out every month (ADR-122 decision 3); a change sends it whole.
 *
 * @param projectId       only when adding
 * @param dayOfMonth      1 to 31; a shorter month pays on its last day
 * @param firstMonth      like 2041-09
 * @param lastMonth       like 2042-08; empty while it goes on
 * @param expectedVersion only when changing: the version the screen loaded
 */
public record ExpensePlanRequest(String projectId, String planName, String category, BigDecimal amount, Integer dayOfMonth, String method,
                                 String payee, String firstMonth, String lastMonth, Long expectedVersion) {
}
