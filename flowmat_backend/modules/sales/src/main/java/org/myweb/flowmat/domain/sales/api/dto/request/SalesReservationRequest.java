package org.myweb.flowmat.domain.sales.api.dto.request;

import java.util.List;

/**
 * Stock to hold for lines of a confirmed sales order (docs/architecture/adr/ADR-066-sales-order-reservations.md); each line is an
 * order line, a stock record and a quantity, as a shipment line is.
 *
 * @param requestId the screen's id for this request; sent again, it answers the order as it is and holds no more
 */
public record SalesReservationRequest(String salesOrderId, String requestId, List<SalesShipmentLineRequest> lines) {
}
