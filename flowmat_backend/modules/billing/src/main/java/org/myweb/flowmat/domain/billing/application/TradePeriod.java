package org.myweb.flowmat.domain.billing.application;

import java.time.LocalDate;
import java.time.YearMonth;
import java.time.temporal.ChronoUnit;

/** A period, both days included, and the earlier one it is set beside (ADR-121 decision 4). */
record TradePeriod(LocalDate from, LocalDate to) {

    /**
     * Whole months go beside as many whole months before; the first days of a month beside the same days of the month before; any
     * other period beside the days just before it, as many.
     */
    TradePeriod before() {
        YearMonth first = YearMonth.from(from);
        YearMonth last = YearMonth.from(to);
        if (from.getDayOfMonth() == 1 && to.equals(last.atEndOfMonth())) {
            long months = ChronoUnit.MONTHS.between(first, last) + 1;
            return new TradePeriod(from.minusMonths(months), last.minusMonths(months).atEndOfMonth());
        }
        if (from.getDayOfMonth() == 1 && first.equals(last)) {
            return new TradePeriod(from.minusMonths(1), to.minusMonths(1));
        }
        return new TradePeriod(from.minusDays(ChronoUnit.DAYS.between(from, to) + 1), from.minusDays(1));
    }

    /** The same days a year earlier; a period that ends with February ends with it there too. */
    TradePeriod yearBefore() {
        LocalDate end = to.minusYears(1);
        return new TradePeriod(from.minusYears(1), to.equals(YearMonth.from(to).atEndOfMonth()) ? YearMonth.from(end).atEndOfMonth() : end);
    }
}
