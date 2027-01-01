package org.myweb.flowmat.domain.sales.api.dto.request;

import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * A customer's price from a quantity on, for a period (docs/architecture/adr/ADR-109-sales-price-tiers.md).
 *
 * @param projectId       only when adding, as are partnerId and itemId
 * @param minQuantity     0 or more, at most ten whole digits and four decimals; the line quantity it starts at
 * @param validFrom       the first order date it holds on
 * @param validTo         the last one; null for no end
 * @param expectedVersion only when changing: the version the screen loaded
 */
public record SalesPriceTierRequest(String projectId, String partnerId, String itemId, BigDecimal minQuantity, LocalDate validFrom,
                                    LocalDate validTo, BigDecimal unitPrice, String note,
                                    @JsonDeserialize(using = VersionDeserializer.class) Long expectedVersion) {
}
