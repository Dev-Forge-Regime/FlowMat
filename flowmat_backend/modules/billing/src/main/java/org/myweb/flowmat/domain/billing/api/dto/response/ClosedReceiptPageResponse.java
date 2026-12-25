package org.myweb.flowmat.domain.billing.api.dto.response;

import java.time.OffsetDateTime;
import java.util.List;

/** Closed receipts, the latest closed first, a page at a time (ADR-103, ADR-106); nextCursor is null at the end. */
public record ClosedReceiptPageResponse(List<Row> rows, String nextCursor) {

    /** supplierName is the name the purchase order keeps. */
    public record Row(PurchaseCandidateResponse receipt, String supplierName, String reason, String closedBy,
                      OffsetDateTime closedAt) {
    }
}
