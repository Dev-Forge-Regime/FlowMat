package org.myweb.flowmat.domain.partner.api.dto.request;

import jakarta.validation.constraints.NotNull;
import java.util.List;

/**
 * Partners from a spreadsheet (docs/architecture/adr/ADR-063-partner-import.md). Every value is text as it was in the file, so
 * a bad business number or a bad number of days is reported against its row instead of failing the whole request.
 *
 * @param dryRun   only check and say what would happen
 * @param skipRows optional: rows to leave out, by their number among the data rows from 1; they are neither checked nor saved
 */
public record PartnerImportRequest(
    String projectId,
    boolean dryRun,
    List<@NotNull(message = "rows must not contain null entries.") PartnerRow> rows,
    List<@NotNull(message = "skipRows must not contain null entries.") Integer> skipRows
) {

    /**
     * One line of the file. A blank value leaves an existing partner's field as it is.
     *
     * @param role   customer, supplier or both (also 고객, 공급처, 둘 다 and the like); needed for a new partner
     * @param active Y/N, yes/no, true/false or 1/0; blank keeps it, and a new partner starts on
     */
    public record PartnerRow(String partnerCode, String partnerName, String role, String businessNumber, String representative,
                      String contactName, String phone, String email, String address, String paymentTermsDays, String note,
                      String active) {
    }
}
