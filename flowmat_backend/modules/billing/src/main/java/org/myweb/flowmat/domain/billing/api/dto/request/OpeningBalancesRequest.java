package org.myweb.flowmat.domain.billing.api.dto.request;

import java.time.LocalDate;
import java.util.List;

/**
 * What was owed before the company moved in, from a sheet or typed (docs/architecture/adr/ADR-126-opening-balances.md).
 *
 * @param side      receivable or payable
 * @param asOf      the last day of the old books
 * @param dryRun    only tells what each row would do
 * @param requestId the screen's id for this entry; sent again, nothing is entered twice. Not needed for a dry run
 */
public record OpeningBalancesRequest(String projectId, String side, LocalDate asOf, List<Row> rows, boolean dryRun, String requestId) {

    /**
     * As typed, so that a cell that cannot be read is told of in its row.
     *
     * @param date      the old document's date; asOf when blank
     * @param dueDate   when it is to be paid; from the partner's payment terms when blank
     * @param reference the old document's number, which tells two rows of one partner apart
     */
    public record Row(String partnerCode, String businessNumber, String partnerName, String amount, String date, String dueDate,
                      String reference, String note) {
    }
}
