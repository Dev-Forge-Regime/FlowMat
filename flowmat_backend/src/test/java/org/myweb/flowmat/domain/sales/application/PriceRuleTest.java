package org.myweb.flowmat.domain.sales.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.sales.api.dto.request.PriceChangeRequest;
import org.myweb.flowmat.global.exception.BusinessException;

/** A new price from the one now (docs/architecture/adr/ADR-128-price-changes.md decision 1). */
class PriceRuleTest {

    @Test
    void addsAPercentOrAnAmountAndRoundsOnce() {
        assertThat(next("percent", "5", "1", "nearest", "1230")).isEqualByComparingTo("1292"); // 1291.5
        assertThat(next("percent", "5", "1", "down", "1230")).isEqualByComparingTo("1291");
        assertThat(next("percent", "5", "10", "up", "1230")).isEqualByComparingTo("1300");
        assertThat(next("percent", "3.5", "100", "nearest", "12000")).isEqualByComparingTo("12400"); // 12420
        assertThat(next("amount", "1,000", "1", "nearest", "500.5")).isEqualByComparingTo("1501"); // 1500.5
        assertThat(next("percent", "10", "0.01", "nearest", "0.35")).isEqualByComparingTo("0.39"); // 0.385
    }

    @Test
    void upIsTheHigherPriceWhenLoweredToo() {
        assertThat(next("percent", "-5", "10", "up", "1230")).isEqualByComparingTo("1170"); // 1168.5
        assertThat(next("percent", "-5", "10", "down", "1230")).isEqualByComparingTo("1160");
        assertThat(next("percent", "5", "10", "nearest", "0")).isEqualByComparingTo("0");
    }

    @Test
    void refusesBelowZeroAndARoundingToNothing() {
        assertThatThrownBy(() -> next("amount", "-600", "1", "nearest", "500")).isInstanceOf(BusinessException.class).hasMessageContaining("below 0");
        assertThatThrownBy(() -> next("percent", "5", "10", "nearest", "3")).isInstanceOf(BusinessException.class).hasMessageContaining("would be 0");
    }

    @Test
    void knowsOnlyItsOwnUnitsAndWays() {
        for (String[] wrong : new String[][] {{"times", "5", "1", "up"}, {"percent", "0", "1", "up"}, {"percent", " ", "1", "up"}, {"percent", "1,0", "1", "up"},
            {"percent", "5", "5", "up"}, {"percent", "5", "1", "even"}, {"percent", "1.00001", "1", "up"}}) {
            assertThatThrownBy(() -> next(wrong[0], wrong[1], wrong[2], wrong[3], "1")).isInstanceOf(BusinessException.class);
        }
    }

    private static BigDecimal next(String by, String value, String unit, String round, String now) {
        return PriceRule.of(new PriceChangeRequest.Rule(by, value, unit, round)).apply(new BigDecimal(now));
    }
}
