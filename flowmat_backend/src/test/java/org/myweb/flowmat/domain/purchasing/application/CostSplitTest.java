package org.myweb.flowmat.domain.purchasing.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.Test;

/** A split always adds up to the amount; the heaviest part takes the odd won (ADR-117 decision 2). */
class CostSplitTest {

    @Test
    void addsUpToTheAmount() {
        assertThat(split("100", "1", "1", "1")).containsExactly("34", "33", "33");
        assertThat(split("100", "1", "4", "2")).containsExactly("14", "58", "28");
        assertThat(split("2", "0.5", "0.25", "0.25", "0")).containsExactly("2", "0", "0", "0");
        assertThat(split("50000", "7.1234")).containsExactly("50000");
    }

    private static List<String> split(String amount, String... weights) {
        return CostSplit.split(new BigDecimal(amount), List.of(weights).stream().map(BigDecimal::new).toList()).stream()
            .map(BigDecimal::toPlainString).toList();
    }
}
