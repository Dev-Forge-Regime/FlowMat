package org.myweb.flowmat.domain.sales.api.dto.request;

import com.fasterxml.jackson.databind.annotation.JsonDeserialize;

/**
 * Confirming, cancelling, closing or reopening, from the version the screen loaded; a cancel or a close says why (ADR-053, ADR-067).
 * A confirm over the customer's credit limit goes through only with overCreditLimit true and a reason (ADR-071 decision 3).
 */
public record SalesOrderActionRequest(@JsonDeserialize(using = VersionDeserializer.class) Long expectedVersion, String reason,
                                      Boolean overCreditLimit) {
}
