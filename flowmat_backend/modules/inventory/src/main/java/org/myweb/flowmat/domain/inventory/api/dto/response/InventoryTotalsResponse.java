package org.myweb.flowmat.domain.inventory.api.dto.response;

import java.math.BigDecimal;

/**
 * Sums over all of a project's stock records.
 *
 * @param value    the stock on hand at the items' unit costs, without the records counted in {@code uncosted}
 * @param uncosted records holding stock of an item without a unit cost; the value is not complete while there are any
 * @param low      records whose available stock is below their minimum
 */
public record InventoryTotalsResponse(long records, BigDecimal value, long uncosted, long low) {
}
