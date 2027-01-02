package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * Money expected in and out (docs/architecture/adr/ADR-112-cash-forecast.md), from {@code today}: invoices past due, the weeks ahead,
 * what comes after them, and estimates with no day to put them on. {@code unappliedIn} and {@code unappliedOut} are money already
 * received or paid that is on no invoice; it is in none of the others. {@code unpricedLines} are purchase lines and receipts
 * left out because they have no price. {@code plansLeftOut} is true for a reader who may not see company expenses (ADR-122).
 */
public record CashForecastResponse(LocalDate today, Flow overdue, List<Week> weeks, Flow later, Flow undated, BigDecimal unappliedIn,
                                   BigDecimal unappliedOut, int unpricedLines, boolean plansLeftOut) {

    /** Both days included. */
    public record Week(LocalDate from, LocalDate to, Flow flow) {
    }

    /**
     * In whole won. {@code invoiced} is the balance of invoices; {@code estimated} what is not invoiced yet, with 10% tax;
     * {@code planned} monthly expenses no expense is written for yet, as planned (ADR-122).
     */
    public record Flow(BigDecimal invoicedIn, BigDecimal estimatedIn, BigDecimal invoicedOut, BigDecimal estimatedOut,
                       BigDecimal plannedOut) {
    }
}
