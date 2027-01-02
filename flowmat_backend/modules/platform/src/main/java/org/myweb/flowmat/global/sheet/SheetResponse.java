package org.myweb.flowmat.global.sheet;

import java.util.List;

/**
 * What each row of a sheet of values did, or would do (docs/architecture/adr/ADR-127-price-sheets.md), in the order sent.
 *
 * @param refused rows that were not saved, those changed by somebody meanwhile too; the others are saved without them
 */
public record SheetResponse(boolean dryRun, int added, int changed, int same, int refused, List<Row> rows) {
    public static final String ADDED = "added";
    public static final String CHANGED = "changed";
    public static final String SAME = "same";
    public static final String REFUSED = "refused";

    /**
     * @param line    the row's number in the sheet, as sent
     * @param outcome added, changed, same or refused
     * @param version the version the row was looked at with, to save it from; null for a value that is not there yet
     * @param message why it is refused
     */
    public record Row(int line, String outcome, String partnerName, String itemCode, String itemName, List<Change> changes, Long version,
                      String message) {
    }

    /** One value that differs: what it is now, null when there is none, and what the sheet makes it. */
    public record Change(String field, String now, String next) {
    }

    public static SheetResponse of(boolean dryRun, List<Row> rows) {
        return new SheetResponse(dryRun, count(rows, ADDED), count(rows, CHANGED), count(rows, SAME), count(rows, REFUSED), rows);
    }

    private static int count(List<Row> rows, String outcome) {
        return (int) rows.stream().filter(one -> outcome.equals(one.outcome())).count();
    }
}
