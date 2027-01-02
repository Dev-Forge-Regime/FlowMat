package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * Money expected to go out every month (ADR-122 decision 3).
 *
 * @param waiting last month and this one, as far as no expense is written for them yet
 */
public record ExpensePlanResponse(String expensePlanId, String projectId, String planName, String category, BigDecimal amount,
                                  int dayOfMonth, String method, String payee, String firstMonth, String lastMonth, long version,
                                  List<Waiting> waiting) {

    /** @param month like 2041-09 */
    public record Waiting(String month, LocalDate dueOn, boolean late) {
    }
}
