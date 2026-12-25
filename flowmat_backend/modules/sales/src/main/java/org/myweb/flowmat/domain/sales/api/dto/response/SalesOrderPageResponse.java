package org.myweb.flowmat.domain.sales.api.dto.response;

import java.util.List;

/**
 * One page of sales orders, newest first (docs/architecture/adr/ADR-103-list-paging.md).
 *
 * @param nextCursor asks for the next page; null at the end
 */
public record SalesOrderPageResponse(List<SalesOrderResponse> items, String nextCursor) {
}
