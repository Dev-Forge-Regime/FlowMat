package org.myweb.flowmat.domain.flowrun.api.dto.response;

import java.util.List;

/**
 * One page of a workflow's flow runs, newest first (docs/architecture/adr/ADR-103-list-paging.md).
 *
 * @param nextCursor asks for the next page; null at the end
 */
public record FlowRunPageResponse(List<FlowRunResponse> items, String nextCursor) {
}
