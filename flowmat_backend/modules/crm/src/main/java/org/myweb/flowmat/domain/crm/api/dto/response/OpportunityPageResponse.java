package org.myweb.flowmat.domain.crm.api.dto.response;

import java.util.List;

/**
 * One page of opportunities, newest first (docs/architecture/adr/ADR-103-list-paging.md).
 *
 * @param nextCursor asks for the next page; null at the end
 */
public record OpportunityPageResponse(List<OpportunityResponse> items, String nextCursor) {
}
