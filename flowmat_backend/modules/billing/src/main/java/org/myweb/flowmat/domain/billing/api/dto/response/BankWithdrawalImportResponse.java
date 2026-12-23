package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * What became of each withdrawal (docs/architecture/adr/ADR-095-bank-withdrawals.md). A row's status is match (one supplier is
 * found or chosen), ambiguous (more than one could be it), unmatched, error (its date or amount cannot be read), recorded,
 * already (the same withdrawal was recorded from an earlier file), duplicate (a payment of this amount to this supplier on this
 * day is there and the person has not said to record it too) or skipped (nobody picked it).
 */
public record BankWithdrawalImportResponse(boolean dryRun, int matched, int recorded, int already, int unmatched, int errors,
                                           List<WithdrawalResult> rows) {

    public record WithdrawalResult(int row, LocalDate paidOn, BigDecimal amount, String payee, String status, String partnerId,
                            String partnerName, List<BankDepositImportResponse.Candidate> candidates, String paymentNumber,
                            String message,
                            /** A suggestion (part of the name, or remembered): the screen does not tick it by itself. */
                            boolean needsConfirmation,
                            /** The number of a payment already there with this supplier, day and amount; null when none. */
                            String duplicateOf,
                            /** The supplier is the one a person picked for this payee name before (ADR-097). */
                            boolean remembered) {
    }
}
