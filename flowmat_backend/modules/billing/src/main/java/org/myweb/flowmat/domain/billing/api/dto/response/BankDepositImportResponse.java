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
                            /** The customer is a suggestion remembered for the depositor's name (ADR-093): it is recorded only if sent back. */
                            boolean remembered) {
    }

    /** A customer an ambiguous row could be. */
    public record Candidate(String partnerId, String partnerName) {
    }
}
