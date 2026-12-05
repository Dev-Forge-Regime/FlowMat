package org.myweb.flowmat.domain.sales.api.dto.request;

import java.time.LocalDate;
import java.util.List;

/**
 * A shipment of a confirmed sales order (docs/architecture/adr/ADR-054-sales-shipments.md).
 *
 * @param requestId       the screen's id for this request; sent again, it answers the shipment it already made
 * @param overCreditLimit true to ship to a customer over its credit limit, with creditReason (ADR-074)
 */
public record SalesShipmentRequest(String salesOrderId, LocalDate shippedOn, String note, String requestId,
                                   List<SalesShipmentLineRequest> lines, Boolean overCreditLimit, String creditReason) {
}
