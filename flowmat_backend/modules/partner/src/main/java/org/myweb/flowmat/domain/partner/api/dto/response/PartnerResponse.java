package org.myweb.flowmat.domain.partner.api.dto.response;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

/** A partner of a project (docs/architecture/adr/ADR-051-partner.md); the business number is shown as 123-45-67890. */
public record PartnerResponse(String partnerId, String projectId, String partnerCode, String partnerName, boolean customer,
                              boolean supplier, String businessNumber, String representative, String contactName, String phone,
                              String email, String address, Integer paymentTermsDays, BigDecimal creditLimit, String note, boolean active, long version,
                              String createdBy, OffsetDateTime createdAt, String updatedBy, OffsetDateTime updatedAt) {
}
