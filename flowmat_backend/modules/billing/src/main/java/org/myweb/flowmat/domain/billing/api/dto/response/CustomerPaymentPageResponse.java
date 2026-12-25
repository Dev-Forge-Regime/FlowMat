package org.myweb.flowmat.domain.billing.api.dto.response;

import java.util.List;

/**
 * One page of customer payments, newest first (docs/architecture/adr/ADR-103-list-paging.md).
 *
 * @param nextCursor asks for the next page; null at the end
 */
public record CustomerPaymentPageResponse(List<CustomerPaymentResponse> items, String nextCursor) {
}
