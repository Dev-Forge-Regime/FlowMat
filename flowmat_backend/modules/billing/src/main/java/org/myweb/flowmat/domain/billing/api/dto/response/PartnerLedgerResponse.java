package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * One partner's account over a period (docs/architecture/adr/ADR-099-partner-ledger.md). Balances are what the customer owes
 * (receivable), or what is owed to the supplier (payable); below zero when money is ahead of the invoices.
 *
 * @param current what the account comes to now, over every entry whatever its date, and how that splits into what the aging
 *                shows
 */
public record PartnerLedgerResponse(String projectId, String partnerId, String partnerName, String side, LocalDate from,
                                    LocalDate to, BigDecimal openingBalance, List<Entry> entries, BigDecimal closingBalance,
                                    Current current) {

    /**
     * One thing that changed the balance.
     *
     * @param kind          invoice, credit_note, write_off, payment or refund; purchase_invoice, purchase_credit_note, supplier_payment,
     *                      offset or supplier_refund; opening_balance on either side (ADR-126)
     * @param relatedNumber the invoice a credit note or write-off is on, the payment a refund gives back, the old document an opening
     *                      balance is for, or the supplier's own
     *                      invoice number; null when none
     * @param cancellation  this entry takes an earlier one back, dated the day it was cancelled
     * @param cancelled     this entry was taken back later
     * @param balance       the balance after this entry
     */
    public record Entry(LocalDate date, String kind, String number, String relatedNumber, boolean cancellation, boolean cancelled,
                        BigDecimal increase, BigDecimal decrease, BigDecimal balance) {
    }

    /**
     * @param balance            every entry together; equal to invoiceBalance less unapplied
     * @param invoiceBalance     what is left on invoices, as the aging has it
     * @param unapplied          money received or paid that is on no invoice, as the aging has it
     * @param unusedReturnCredit return credits from the supplier that no offset has used; they are not in any balance
     */
    public record Current(BigDecimal balance, BigDecimal invoiceBalance, BigDecimal unapplied, BigDecimal unusedReturnCredit) {
    }
}
