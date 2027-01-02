package org.myweb.flowmat.global.sheet;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import lombok.extern.slf4j.Slf4j;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.util.CsvDecimalParser;
import org.springframework.dao.DataAccessException;

/**
 * Goes through the rows of a sheet of values (docs/architecture/adr/ADR-127-price-sheets.md decisions 2 and 3): each row is worked out
 * against what is stored now, and when it is not a dry run saved by itself, from the version it was looked at with. A row that
 * cannot be saved stops no other.
 */
@Slf4j
public final class SheetRun {
    public static final int MAX_ROWS = 1000;

    /** What a row comes to: whose value it is, what differs, and how it is saved. */
    public record Plan(String key, String partnerName, String itemCode, String itemName, Long version, List<SheetResponse.Change> changes,
                       Runnable save) {
    }

    private SheetRun() {
    }

    public static <R> List<R> rows(List<R> sent) {
        if (sent == null || sent.isEmpty()) {
            throw bad("The sheet has no rows.");
        }
        if (sent.size() > MAX_ROWS) {
            throw bad("Send at most " + MAX_ROWS + " rows at a time.");
        }
        if (sent.stream().anyMatch(Objects::isNull)) {
            throw bad("A row is empty.");
        }
        return sent;
    }

    /**
     * @param seen the version a row was looked at with; only asked when saving
     * @param plan works a row out, or refuses it
     */
    public static <R> SheetResponse run(boolean dryRun, List<R> rows, Function<R, Integer> lineOf, Function<R, Long> seen, Function<R, Plan> plan) {
        List<SheetResponse.Row> told = new ArrayList<>();
        Map<String, Integer> lines = new HashMap<>();
        for (R row : rows) {
            Integer given = lineOf.apply(row);
            int line = given == null ? told.size() + 1 : given;
            Plan planned = null;
            try {
                planned = plan.apply(row);
                Integer earlier = lines.putIfAbsent(planned.key(), line);
                if (earlier != null) {
                    throw bad("Row " + earlier + " is for the same one; keep one of them.");
                }
                // Before the version: a save sent again after a lost answer finds its own work done.
                if (planned.changes().isEmpty()) {
                    told.add(row(line, SheetResponse.SAME, planned, null));
                    continue;
                }
                if (!dryRun) {
                    if (!Objects.equals(seen.apply(row), planned.version())) {
                        throw changedSince();
                    }
                    planned.save().run();
                }
                told.add(row(line, planned.version() == null ? SheetResponse.ADDED : SheetResponse.CHANGED, planned, null));
            } catch (BusinessException refusal) {
                told.add(row(line, SheetResponse.REFUSED, planned, refusal.getMessage()));
            } catch (DataAccessException failure) {
                log.warn("A row of a sheet could not be saved", failure);
                told.add(row(line, SheetResponse.REFUSED, planned, "It could not be saved. Try again."));
            }
        }
        return SheetResponse.of(dryRun, told);
    }

    private static SheetResponse.Row row(int line, String outcome, Plan plan, String message) {
        return plan == null ? new SheetResponse.Row(line, outcome, null, null, null, List.of(), null, message)
            : new SheetResponse.Row(line, outcome, plan.partnerName(), plan.itemCode(), plan.itemName(), plan.changes(), plan.version(), message);
    }

    /** Refuses a row whose value is not what was looked at any more. */
    public static BusinessException changedSince() {
        return new BusinessException(ErrorCode.CONFLICT, "It was changed after the sheet was looked at; look again.");
    }

    /** Adds the value to what differs, if it does. */
    public static void differ(List<SheetResponse.Change> changes, String field, String now, String next) {
        if (!Objects.equals(now, next)) {
            changes.add(new SheetResponse.Change(field, now, next));
        }
    }

    /** A price as typed, such as 1,200; null when blank. Its limits are the caller's. */
    public static BigDecimal price(String typed) {
        if (typed == null || typed.isBlank()) {
            return null;
        }
        String plain = typed.trim();
        if (plain.length() <= 30 && plain.matches("[-+]?[0-9][0-9,]*(\\.[0-9]+)?")) {
            try {
                return CsvDecimalParser.parse(plain);
            } catch (NumberFormatException wrong) {
                // Told below, as any other text that is no number.
            }
        }
        throw bad("The price is a number like 1,200, not " + (plain.length() > 30 ? plain.substring(0, 30) : plain) + ".");
    }

    /** 1200.5000 as 1200.5; null stays null. */
    public static String plain(BigDecimal value) {
        return value == null ? null : value.signum() == 0 ? "0" : value.stripTrailingZeros().toPlainString();
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
