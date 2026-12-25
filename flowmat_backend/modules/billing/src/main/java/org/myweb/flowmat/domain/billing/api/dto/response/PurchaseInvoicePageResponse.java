package org.myweb.flowmat.domain.billing.api.dto.response;

import java.util.List;

/**
 * One page of supplier invoices, newest first (docs/architecture/adr/ADR-103-list-paging.md).
 *
 * @param nextCursor asks for the next page; null at the end
 */
public record PurchaseInvoicePageResponse(List<PurchaseInvoiceResponse> items, String nextCursor) {
}
