package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * What became of each deposit (docs/architecture/adr/ADR-073-bank-deposits.md decision 3). A row's status is match (a customer
 * is found or chosen), ambiguous (more than one customer could be it), unmatched, error (its date or amount cannot be read),
 * recorded, or already (the same deposit was recorded from an earlier file).
 */
public record BankDepositImportResponse(boolean dryRun, int matched, int recorded, int already, int unmatched, int errors,
                                        List<RowResult> rows) {

    public record RowResult(int row, LocalDate receivedOn, BigDecimal amount, String depositor, String status, String partnerId,
                            String partnerName, List<Candidate> candidates, String paymentNumber, String message,
                            /** The suggestion comes from what was remembered for the depositor's name (ADR-093). */
                            boolean remembered,
                            /**
                             * The customer is a suggestion, remembered or matched by part of the name: it is recorded only if
                             * the screen sends it back.
                             */
                            boolean needsConfirmation) {
    }

    /** A customer an ambiguous row could be. */
    public record Candidate(String partnerId, String partnerName) {
    }
}
