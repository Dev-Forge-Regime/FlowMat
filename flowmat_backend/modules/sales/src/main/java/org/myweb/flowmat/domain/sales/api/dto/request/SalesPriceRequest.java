package org.myweb.flowmat.domain.sales.api.dto.request;

import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import java.math.BigDecimal;

/**
 * A customer's price for an item (docs/architecture/adr/ADR-072-customer-prices.md).
 *
 * @param projectId       only when adding
 * @param partnerId       only when adding: an active customer of the project
 * @param itemId          only when adding: an active item of the project
 * @param unitPrice       0 or more, at most ten whole digits and four decimals
 * @param expectedVersion only when changing: the version the screen loaded
 */
public record SalesPriceRequest(String projectId, String partnerId, String itemId, BigDecimal unitPrice, String note,
                                @JsonDeserialize(using = VersionDeserializer.class) Long expectedVersion) {
}
