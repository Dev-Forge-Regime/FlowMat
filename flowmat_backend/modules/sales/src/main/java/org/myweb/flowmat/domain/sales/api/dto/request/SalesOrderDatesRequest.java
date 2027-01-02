package org.myweb.flowmat.domain.sales.api.dto.request;

import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import java.time.LocalDate;
import java.util.List;

/**
 * New due dates of a confirmed order, with the reason (docs/architecture/adr/ADR-120-order-line-due-dates.md).
 *
 * @param expectedVersion the version the screen loaded
 * @param dueDate         the order's own, sent whole: empty takes it away
 * @param lines           only the lines to move; the others keep theirs
 */
public record SalesOrderDatesRequest(@JsonDeserialize(using = VersionDeserializer.class) Long expectedVersion, LocalDate dueDate,
                                     List<Line> lines, String reason) {

    /** @param dueDate empty for a line that follows the order's date */
    public record Line(String lineId, LocalDate dueDate) {
    }
}
