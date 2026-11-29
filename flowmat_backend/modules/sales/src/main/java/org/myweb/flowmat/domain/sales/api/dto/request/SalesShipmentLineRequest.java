package org.myweb.flowmat.domain.sales.api.dto.request;

import java.math.BigDecimal;

/** How much of an order line leaves from one stock record. */
public record SalesShipmentLineRequest(String orderLineId, String inventoryId, BigDecimal quantity) {
}
