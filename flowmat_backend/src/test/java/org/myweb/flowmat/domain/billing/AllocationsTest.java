package org.myweb.flowmat.domain.billing;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.billing.application.Allocations;

/** How a payment fills a customer's invoices and how a balance ages (docs/architecture/adr/ADR-057-customer-payments.md). */
class AllocationsTest {
    private static final LocalDate DAY = LocalDate.of(2026, 12, 1);

    @Test
    void fillsTheInvoicesThatFallDueFirstThenByNumberUntilTheMoneyRunsOut() {
        List<Allocations.Open> open = List.of(
            new Allocations.Open("c", "INV-0003", DAY.plusDays(10), new BigDecimal("500")),
            new Allocations.Open("b", "INV-0002", DAY, new BigDecimal("300")),
            new Allocations.Open("a", "INV-0001", DAY, new BigDecimal("0")),
            new Allocations.Open("d", "INV-0004", DAY, new BigDecimal("400")));

        assertThat(Allocations.fill(open, new BigDecimal("1000"))).containsExactly(
            new Allocations.Share("b", new BigDecimal("300")), new Allocations.Share("d", new BigDecimal("400")),
            new Allocations.Share("c", new BigDecimal("300")));
        assertThat(Allocations.fill(open, new BigDecimal("2000"))).extracting(Allocations.Share::amount)
            .containsExactly(new BigDecimal("300"), new BigDecimal("400"), new BigDecimal("500"));
        assertThat(Allocations.fill(List.of(), new BigDecimal("10"))).isEmpty();
    }

    /** INV-9999 is lower than INV-10000. */
    @Test
    void invoicesDueTheSameDayAreFilledByNumberPastFourDigits() {
        List<Allocations.Open> open = List.of(new Allocations.Open("later", "INV-10000", DAY, BigDecimal.TEN),
            new Allocations.Open("first", "INV-9999", DAY, BigDecimal.TEN));
        assertThat(Allocations.fill(open, new BigDecimal("12"))).containsExactly(
            new Allocations.Share("first", BigDecimal.TEN), new Allocations.Share("later", BigDecimal.TWO));
    }

    @Test
    void anAmountIsWholeWonMoreThanZero() {
        assertThat(Allocations.won(new BigDecimal("10560"))).isEqualByComparingTo("10560");
        assertThat(Allocations.won(new BigDecimal("10560.00"))).isEqualByComparingTo("10560");
        assertThat(Allocations.won(new BigDecimal("10.5"))).isNull();
        assertThat(Allocations.won(BigDecimal.ZERO)).isNull();
        assertThat(Allocations.won(new BigDecimal("-1"))).isNull();
        assertThat(Allocations.won(Allocations.MAX_AMOUNT.add(BigDecimal.ONE))).isNull();
        assertThat(Allocations.won(null)).isNull();
    }

    @Test
    void aBalanceAgesByDaysPastItsDueDate() {
        assertThat(Allocations.bucket(DAY, DAY)).isZero();
        assertThat(Allocations.bucket(DAY, DAY.minusDays(5))).isZero();
        assertThat(Allocations.bucket(DAY, DAY.plusDays(1))).isEqualTo(1);
        assertThat(Allocations.bucket(DAY, DAY.plusDays(30))).isEqualTo(1);
        assertThat(Allocations.bucket(DAY, DAY.plusDays(31))).isEqualTo(2);
        assertThat(Allocations.bucket(DAY, DAY.plusDays(61))).isEqualTo(3);
        assertThat(Allocations.bucket(DAY, DAY.plusDays(90))).isEqualTo(3);
        assertThat(Allocations.bucket(DAY, DAY.plusDays(91))).isEqualTo(4);
    }
}
