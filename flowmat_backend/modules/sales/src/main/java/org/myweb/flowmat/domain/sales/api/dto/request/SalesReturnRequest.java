package org.myweb.flowmat.domain.sales.api.dto.request;

import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * Part of a shipment line the customer sends back (docs/architecture/adr/ADR-069-sales-returns.md).
 *
 * @param location  where it goes back into stock; empty for the place it left from
 * @param replace   the customer wants it again, so it is left to ship once more
 * @param requestId the screen's id for this request; sent again, it answers the return it already made
 */
public record SalesReturnRequest(String shipmentLineId, BigDecimal quantity, String location, Boolean replace, LocalDate returnedOn,
                                 String reason, String requestId) {
}
