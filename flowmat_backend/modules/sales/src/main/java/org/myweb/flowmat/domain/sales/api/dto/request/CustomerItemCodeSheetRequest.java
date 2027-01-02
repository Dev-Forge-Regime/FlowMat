package org.myweb.flowmat.domain.sales.api.dto.request;

import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import java.util.List;

/**
 * What customers call our items, from a sheet (docs/architecture/adr/ADR-127-price-sheets.md).
 *
 * @param dryRun only tells what each row would do
 */
public record CustomerItemCodeSheetRequest(String projectId, boolean dryRun, List<Row> rows) {

    /**
     * As typed, so that a cell that cannot be read is told of in its row; a blank leaves a value as it is.
     *
     * @param line    the row's number in the sheet
     * @param version only when saving: the version the row was looked at with, null when there was nothing yet
     */
    public record Row(Integer line, String partnerCode, String partnerName, String itemCode, String itemName, String customerItemCode,
                      String customerItemName,
                      @JsonDeserialize(using = VersionDeserializer.class) Long version) {
    }
}
