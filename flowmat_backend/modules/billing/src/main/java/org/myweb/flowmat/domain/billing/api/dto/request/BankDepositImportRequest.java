package org.myweb.flowmat.domain.billing.api.dto.request;

import java.util.List;

/**
 * Deposits read from a bank statement (docs/architecture/adr/ADR-073-bank-deposits.md), checked first and recorded once the
 * user agrees. Dates and amounts come as the file shows them; the server reads each row and says what is wrong with it.
 *
 * @param dryRun true checks and matches only; false records the rows that have a customer
 * @param rows   at most 1,000, in the file's order
 */
public record BankDepositImportRequest(String projectId, Boolean dryRun, List<Row> rows) {

    /**
     * One deposit.
     *
     * @param receivedOn like 2041-09-01, 2041.09.01, 2041/09/01 or 20410901; a time after it is ignored
     * @param amount     whole won, commas allowed
     * @param depositor  the name the bank shows for who sent it
     * @param memo       the statement's memo, if any
     * @param partnerId  the customer chosen on the screen; empty to match by the depositor's name
     * @param allowDuplicate record it although a payment of this amount from this customer on this day is already there
     */
    public record Row(String receivedOn, String amount, String depositor, String memo, String partnerId, Boolean allowDuplicate) {
    }
}
