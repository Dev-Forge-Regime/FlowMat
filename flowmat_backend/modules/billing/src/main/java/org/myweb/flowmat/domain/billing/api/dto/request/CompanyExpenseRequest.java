package org.myweb.flowmat.domain.billing.api.dto.request;

import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * Money spent without an invoice (docs/architecture/adr/ADR-122-company-expenses.md).
 *
 * @param spentOn       today or before, in an open month
 * @param amount        whole won, more than 0
 * @param expensePlanId with planMonth (like 2041-09), when it is the real one of a monthly plan
 */
public record CompanyExpenseRequest(String projectId, LocalDate spentOn, String category, BigDecimal amount, String method, String payee,
                                    String note, String expensePlanId, String planMonth, String requestId) {
}
