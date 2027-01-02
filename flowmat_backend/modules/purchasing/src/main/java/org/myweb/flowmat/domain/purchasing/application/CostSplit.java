package org.myweb.flowmat.domain.purchasing.application;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.List;

/** Splits an amount in whole won by weight (docs/architecture/adr/ADR-117-purchase-extra-costs.md decision 2). */
final class CostSplit {

    private CostSplit() {
    }

    /** Each part is cut to the won and the heaviest, the first of equals, takes what is left, so the parts add up to the amount. */
    static List<BigDecimal> split(BigDecimal amount, List<BigDecimal> weights) {
        BigDecimal all = weights.stream().reduce(BigDecimal.ZERO, BigDecimal::add);
        if (all.signum() <= 0) {
            throw new IllegalArgumentException("The weights add up to nothing.");
        }
        List<BigDecimal> parts = new ArrayList<>();
        int heaviest = 0;
        for (int i = 0; i < weights.size(); i++) {
            parts.add(amount.multiply(weights.get(i)).divide(all, 0, RoundingMode.DOWN));
            if (weights.get(i).compareTo(weights.get(heaviest)) > 0) {
                heaviest = i;
            }
        }
        BigDecimal left = amount.subtract(parts.stream().reduce(BigDecimal.ZERO, BigDecimal::add));
        parts.set(heaviest, parts.get(heaviest).add(left));
        return parts;
    }
}
