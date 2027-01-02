package org.myweb.flowmat.domain.sales.api.dto.response;

import java.time.OffsetDateTime;

/** What a customer calls an item (docs/architecture/adr/ADR-119-customer-item-codes.md), with the item as it is now; no item code when it was deleted. */
public record CustomerItemCodeResponse(String codeId, String projectId, String partnerId, String itemId, String itemCode, String itemName,
                                       String customerItemCode, String customerItemName, long version, String createdBy,
                                       OffsetDateTime createdAt, String updatedBy, OffsetDateTime updatedAt) {
}
