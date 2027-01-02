package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * Every customer's account over a period (docs/architecture/adr/ADR-125-month-end-batch.md decision 6), by name.
 *
 * @param nothing customers in use with no entry in the period and no balance before it, who get no statement
 */
public record CustomerStatementsResponse(String projectId, LocalDate from, LocalDate to, List<Statement> statements, int nothing) {

    /** One customer's: what it owed before the period, what happened in it and what it owes at its end. */
    public record Statement(String partnerId, String partnerName, BigDecimal openingBalance, List<PartnerLedgerResponse.Entry> entries,
                            BigDecimal closingBalance) {
    }
}
