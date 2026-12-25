package org.myweb.flowmat.domain.inventory.api.dto.response;

import java.util.List;

/**
 * One page of LOTs, newest first (docs/architecture/adr/ADR-103-list-paging.md).
 *
 * @param nextCursor asks for the next page; null at the end
 */
public record LotPageResponse(List<LotResponse> items, String nextCursor) {
}
