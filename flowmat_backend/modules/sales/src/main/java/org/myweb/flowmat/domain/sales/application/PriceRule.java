package org.myweb.flowmat.domain.sales.application;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import java.util.Map;
import org.myweb.flowmat.domain.sales.api.dto.request.PriceChangeRequest;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.sheet.SheetRun;

/**
 * How a new price comes from the one now (docs/architecture/adr/ADR-128-price-changes.md decision 1): a percent or an amount is added,
 * then the result is rounded once to the unit. Up is towards the higher price, lowered or raised.
 */
record PriceRule(boolean percent, BigDecimal value, BigDecimal unit, RoundingMode round) {
    private static final BigDecimal HUNDRED = new BigDecimal(100);
    private static final List<BigDecimal> UNITS = List.of(new BigDecimal("0.01"), BigDecimal.ONE, BigDecimal.TEN, HUNDRED);
    private static final Map<String, RoundingMode> ROUNDS = Map.of("up", RoundingMode.CEILING, "down", RoundingMode.FLOOR, "nearest",
        RoundingMode.HALF_UP);

    static PriceRule of(PriceChangeRequest.Rule asked) {
        if (asked == null || !"percent".equals(asked.by()) && !"amount".equals(asked.by())) {
            throw bad("by is percent or amount.");
        }
        BigDecimal value = SheetRun.price(asked.value());
        if (value == null || value.signum() == 0) {
            throw bad("Say how much the prices change.");
        }
        if (value.stripTrailingZeros().scale() > 4 || value.abs().compareTo(new BigDecimal("10000000000")) >= 0) {
            throw bad("The change has at most ten whole digits and four decimals.");
        }
        BigDecimal unit = SheetRun.price(asked.unit());
        if (unit == null || UNITS.stream().noneMatch(one -> one.compareTo(unit) == 0)) {
            throw bad("unit is 0.01, 1, 10 or 100.");
        }
        RoundingMode round = asked.round() == null ? null : ROUNDS.get(asked.round());
        if (round == null) {
            throw bad("round is up, down or nearest.");
        }
        return new PriceRule("percent".equals(asked.by()), value, unit, round);
    }

    /** The new price, or why there is none: below 0, or rounded to nothing though there was a price. */
    BigDecimal apply(BigDecimal now) {
        BigDecimal raw = percent ? now.add(now.multiply(value).movePointLeft(2)) : now.add(value);
        if (raw.signum() < 0) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "The new price would be below 0.");
        }
        BigDecimal next = raw.divide(unit, 0, round).multiply(unit);
        if (next.signum() == 0 && now.signum() != 0) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "The new price would be 0; type one if it is to be free.");
        }
        return next;
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
