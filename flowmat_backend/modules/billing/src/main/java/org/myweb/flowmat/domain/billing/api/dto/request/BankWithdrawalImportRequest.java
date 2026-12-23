package org.myweb.flowmat.domain.billing.api.dto.request;

import java.util.List;

/**
 * Withdrawals read from a bank statement (docs/architecture/adr/ADR-095-bank-withdrawals.md), matched to suppliers first and
 * recorded as payments once a person has picked them.
 *
 * @param dryRun true checks and matches only; false records the rows that name a supplier
 * @param rows   all the file's withdrawals, at most 1,000, in the file's order; those not picked come without a supplier
 */
public record BankWithdrawalImportRequest(String projectId, Boolean dryRun, List<WithdrawalRow> rows) {

    /**
     * One withdrawal.
     *
     * @param paidOn         like 2041-09-01, 2041.09.01, 2041/09/01 or 20410901; a time after it is ignored
     * @param amount         whole won, commas allowed
     * @param payee          the name the bank shows for who got it
     * @param memo           the statement's memo, if any
     * @param partnerId      the supplier the person picked; a row is recorded only with one
     * @param allowDuplicate record it although a payment of this amount to this supplier on this day is already there
     */
    public record WithdrawalRow(String paidOn, String amount, String payee, String memo, String partnerId, Boolean allowDuplicate) {
    }
}
