package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;

/** Money spent without an invoice (ADR-122); planMonth is like 2041-09 when it is the real one of a plan. */
public record CompanyExpenseResponse(String expenseId, String projectId, String expenseNumber, String status, LocalDate spentOn,
                                     String category, BigDecimal amount, String method, String payee, String note, String expensePlanId,
                                     String planMonth, String createdBy, OffsetDateTime createdAt, String cancelledBy,
                                     OffsetDateTime cancelledAt, String cancelReason) {
}
