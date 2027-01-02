package org.myweb.flowmat.domain.sales.api.dto.request;

import com.fasterxml.jackson.databind.annotation.JsonDeserialize;

/**
 * What a customer calls an item (docs/architecture/adr/ADR-119-customer-item-codes.md).
 *
 * @param projectId        only when adding
 * @param partnerId        only when adding: an active customer of the project
 * @param itemId           only when adding: an active item of the project
 * @param customerItemCode at most 50 characters; one item of the customer's has it
 * @param customerItemName at most 100 characters; empty when the customer uses our name
 * @param expectedVersion  only when changing: the version the screen loaded
 */
public record CustomerItemCodeRequest(String projectId, String partnerId, String itemId, String customerItemCode, String customerItemName,
                                      @JsonDeserialize(using = VersionDeserializer.class) Long expectedVersion) {
}
