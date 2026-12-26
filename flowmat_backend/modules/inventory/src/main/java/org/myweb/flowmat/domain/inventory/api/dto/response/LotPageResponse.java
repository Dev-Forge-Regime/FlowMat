package org.myweb.flowmat.domain.inventory.api.dto.response;

import java.util.List;

/**
 * One page of LOTs, newest first (docs/architecture/adr/ADR-103-list-paging.md).
 *
 * @param nextCursor    asks for the next page; null at the end
 * @param receiptChecks what the receipt checks of these LOTs still need, when the search asked by them; null otherwise
 */
public record LotPageResponse(List<LotResponse> items, String nextCursor, List<ReceiptChecks> receiptChecks) {

    /**
     * @param missing required checks not recorded
     * @param failed  checks whose latest result failed
     */
    public record ReceiptChecks(String lotId, int missing, int failed) {
    }
}
