package org.myweb.flowmat.domain.purchasing.api.dto.response;

import java.util.List;

/**
 * One page of purchase orders, newest first (docs/architecture/adr/ADR-103-list-paging.md).
 *
 * @param nextCursor asks for the next page; null at the end
 */
public record PurchaseOrderPageResponse(List<PurchaseOrderResponse> items, String nextCursor) {
}
