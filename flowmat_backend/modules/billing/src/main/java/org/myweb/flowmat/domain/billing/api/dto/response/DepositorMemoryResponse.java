package org.myweb.flowmat.domain.billing.api.dto.response;

import java.time.OffsetDateTime;

/** A remembered depositor name and the customer it was tied to (docs/architecture/adr/ADR-093-bank-depositor-memory.md). */
public record DepositorMemoryResponse(String memoryId, String depositor, String partnerId, String partnerName, boolean active,
                                      OffsetDateTime updatedAt) {
}
