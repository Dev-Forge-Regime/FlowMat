package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.domain.entity.CompanyExpense;
import org.myweb.flowmat.domain.billing.domain.entity.ExpensePlan;
import org.myweb.flowmat.domain.billing.repository.CompanyExpenseRepository;
import org.myweb.flowmat.domain.billing.repository.ExpensePlanRepository;
import org.springframework.stereotype.Component;

/**
 * The months of plans no expense is written for yet (ADR-122 decision 4): what is still expected to go out. Written, a month is gone
 * from here; its expense cancelled, it is back. The caller checks who asks.
 */
@Component
@RequiredArgsConstructor
class PlannedExpenses {
    private final ExpensePlanRepository plans;
    private final CompanyExpenseRepository expenses;

    record Planned(ExpensePlan plan, YearMonth month, LocalDate dueOn) {
        BigDecimal amount() {
            return plan.getAmount();
        }
    }

    /** From last month, as a bill may be written late, to the month of the day given, by plan. */
    Map<String, List<Planned>> unwritten(String projectId, LocalDate today, LocalDate until) {
        YearMonth start = YearMonth.from(today).minusMonths(1);
        Set<String> written = expenses.findAllByProjectIdAndStatusAndPlanMonthGreaterThanEqual(projectId, CompanyExpense.RECORDED,
                start.atDay(1)).stream()
            .map(one -> one.getExpensePlanId() + "|" + YearMonth.from(one.getPlanMonth())).collect(Collectors.toSet());
        return plans.findAllByProjectId(projectId).stream().collect(Collectors.toMap(ExpensePlan::getExpensePlanId, plan -> {
            List<Planned> open = new ArrayList<>();
            for (YearMonth month = start; !month.isAfter(YearMonth.from(until)); month = month.plusMonths(1)) {
                if (runs(plan, month) && !written.contains(plan.getExpensePlanId() + "|" + month)) {
                    open.add(new Planned(plan, month, dueOn(plan, month)));
                }
            }
            return open;
        }));
    }

    static boolean runs(ExpensePlan plan, YearMonth month) {
        return !month.isBefore(YearMonth.from(plan.getFirstMonth()))
            && (plan.getLastMonth() == null || !month.isAfter(YearMonth.from(plan.getLastMonth())));
    }

    static LocalDate dueOn(ExpensePlan plan, YearMonth month) {
        return month.atDay(Math.min(plan.getDayOfMonth(), month.lengthOfMonth()));
    }
}
