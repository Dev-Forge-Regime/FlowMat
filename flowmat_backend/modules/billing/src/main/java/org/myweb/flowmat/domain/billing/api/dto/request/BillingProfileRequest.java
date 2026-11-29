package org.myweb.flowmat.domain.billing.api.dto.request;

import com.fasterxml.jackson.databind.annotation.JsonDeserialize;

/**
 * The company's business details, sent whole (ADR-056 decision 2).
 *
 * @param expectedVersion the version the form loaded; none for the first save
 */
public record BillingProfileRequest(String companyName, String businessNumber, String representative, String address,
                                    String businessType, String businessItem, String email,
                                    @JsonDeserialize(using = VersionDeserializer.class) Long expectedVersion) {
}
