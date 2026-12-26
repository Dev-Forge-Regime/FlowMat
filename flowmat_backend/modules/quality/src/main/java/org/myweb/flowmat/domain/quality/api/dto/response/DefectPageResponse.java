package org.myweb.flowmat.domain.quality.api.dto.response;

import java.util.List;

/**
 * One page of defects, newest first (docs/architecture/adr/ADR-103-list-paging.md).
 *
 * @param nextCursor asks for the next page; null at the end
 */
public record DefectPageResponse(List<DefectResponse> items, String nextCursor) {
}
