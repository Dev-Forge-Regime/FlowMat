package org.myweb.flowmat.domain.billing.api.dto.response;

import java.time.OffsetDateTime;

/** A remembered payee name and the supplier it was tied to (docs/architecture/adr/ADR-097-bank-payee-memory.md). */
public record PayeeMemoryResponse(String memoryId, String payee, String partnerId, String partnerName, boolean active,
                                  OffsetDateTime updatedAt) {
}
