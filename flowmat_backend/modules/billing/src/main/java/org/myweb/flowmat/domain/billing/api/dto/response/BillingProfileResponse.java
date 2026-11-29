package org.myweb.flowmat.domain.billing.api.dto.response;

import java.time.OffsetDateTime;

/** The company's business details; the business number is shown as 123-45-67890. */
public record BillingProfileResponse(String projectId, String companyName, String businessNumber, String representative,
                                     String address, String businessType, String businessItem, String email, long version,
                                     String updatedBy, OffsetDateTime updatedAt) {
}
