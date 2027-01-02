package org.myweb.flowmat.domain.billing.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import org.junit.jupiter.api.Test;

/** The earlier period a period is set beside (docs/architecture/adr/ADR-121-trade-status.md decision 4). */
class TradePeriodTest {

    @Test
    void monthsGoBesideMonthsAndOtherDaysBesideTheDaysBefore() {
        assertThat(of("2041-03-01", "2041-03-31").before()).isEqualTo(of("2041-02-01", "2041-02-28"));
        assertThat(of("2041-01-01", "2041-03-31").before()).isEqualTo(of("2040-10-01", "2040-12-31"));
        assertThat(of("2041-03-01", "2041-03-12").before()).isEqualTo(of("2041-02-01", "2041-02-12"));
        assertThat(of("2041-03-01", "2041-03-30").before()).isEqualTo(of("2041-02-01", "2041-02-28"));
        assertThat(of("2041-03-05", "2041-03-11").before()).isEqualTo(of("2041-02-26", "2041-03-04"));
        assertThat(of("2041-03-05", "2041-03-05").before()).isEqualTo(of("2041-03-04", "2041-03-04"));
    }

    @Test
    void aYearEarlierKeepsTheEndOfFebruary() {
        assertThat(of("2041-02-01", "2041-02-28").yearBefore()).isEqualTo(of("2040-02-01", "2040-02-29"));
        assertThat(of("2040-02-01", "2040-02-29").yearBefore()).isEqualTo(of("2039-02-01", "2039-02-28"));
        assertThat(of("2041-03-05", "2041-03-11").yearBefore()).isEqualTo(of("2040-03-05", "2040-03-11"));
    }

    private static TradePeriod of(String from, String to) {
        return new TradePeriod(LocalDate.parse(from), LocalDate.parse(to));
    }
}
