package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * What each row did, or would do, in the order sent (ADR-126 decision 4).
 *
 * @param entered     rows entered, or that would be
 * @param totalAmount what they come to, to compare with the old program
 * @param refused     rows that could not be read or matched; the others are entered without them
 */
public record OpeningBalancesResponse(boolean dryRun, int entered, BigDecimal totalAmount, int refused, List<Row> rows) {

    /**
     * @param row     from 1
     * @param outcome entered, already (the same one stands), nothing (the amount is 0) or refused
     * @param number  the opening balance's number, when it stands
     * @param message why it is refused or already there
     */
    public record Row(int row, String outcome, String partnerId, String partnerName, BigDecimal amount, LocalDate date, LocalDate dueDate,
                      String reference, String number, String message) {
    }
}
