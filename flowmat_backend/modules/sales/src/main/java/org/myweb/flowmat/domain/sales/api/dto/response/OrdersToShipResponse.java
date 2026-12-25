package org.myweb.flowmat.domain.sales.api.dto.response;

import java.math.BigDecimal;

/**
 * The confirmed orders not shipped in full and what is left of them at the order prices (docs/architecture/adr/ADR-062-overview.md).
 */
public record OrdersToShipResponse(long count, BigDecimal value) {
}
