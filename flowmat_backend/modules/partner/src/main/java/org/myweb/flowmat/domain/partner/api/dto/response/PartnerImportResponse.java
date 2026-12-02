package org.myweb.flowmat.domain.partner.api.dto.response;

import java.util.List;

/**
 * What a partner import did or would do (docs/architecture/adr/ADR-063-partner-import.md).
 *
 * @param applied true when the changes were saved: not a dry run and no row that was not left out had an error
 * @param skipped rows the request left out
 */
public record PartnerImportResponse(boolean dryRun, boolean applied, int created, int updated, int unchanged, int errors, int skipped,
                                    List<PartnerRowResult> rows) {

    /**
     * @param row     the row's number among the data rows, from 1
     * @param action  create, update, unchanged, error or skipped
     * @param message what changes for an update, what is wrong for an error
     */
    public record PartnerRowResult(int row, String partnerCode, String partnerName, String action, String message) {
    }
}
