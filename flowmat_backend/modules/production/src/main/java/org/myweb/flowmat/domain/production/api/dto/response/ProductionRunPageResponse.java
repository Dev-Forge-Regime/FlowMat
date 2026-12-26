package org.myweb.flowmat.domain.production.api.dto.response;

import java.util.List;

/**
 * One page of a workflow's production runs, newest first (docs/architecture/adr/ADR-103-list-paging.md).
 *
 * @param nextCursor asks for the next page; null at the end
 */
public record ProductionRunPageResponse(List<ProductionRunResponse> items, String nextCursor) {
}
