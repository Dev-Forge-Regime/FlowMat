package org.myweb.flowmat.domain.sales.api.dto.request;

import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import java.util.List;

/**
 * Confirming, cancelling, closing or reopening, from the version the screen loaded; a cancel or a close says why (ADR-053, ADR-067).
 * A confirm over the customer's credit limit goes through only with overCreditLimit true and a reason (ADR-071 decision 3).
 * A cancel or a close also cancels the work orders in cancelWorkOrderIds, all or none; none are when it is left out (ADR-055 decision 7).
 */
public record SalesOrderActionRequest(@JsonDeserialize(using = VersionDeserializer.class) Long expectedVersion, String reason,
                                      Boolean overCreditLimit, List<String> cancelWorkOrderIds) {
}
