package org.myweb.flowmat.domain.purchasing.application.publicapi;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** What is ordered and still to come, line by line, for the cash forecast (docs/architecture/adr/ADR-112-cash-forecast.md). No access check. */
public interface OpenPurchaseQuery {

    /** The lines of the project's ordered purchase orders with something left to receive. */
    List<OpenLine> openLines(String projectId);

    /**
     * {@code supplierId} is null on an older order that keeps only the name. {@code expectedDate} is the line's, else the order's,
     * else null. {@code value} is what is left at the line's price, null when it has none.
     */
    record OpenLine(String supplierId, String supplierName, LocalDate expectedDate, BigDecimal value) {
    }
}
