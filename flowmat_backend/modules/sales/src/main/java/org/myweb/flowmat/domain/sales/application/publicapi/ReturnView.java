package org.myweb.flowmat.domain.sales.application.publicapi;

import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * A customer return of part of a shipment line (docs/architecture/adr/ADR-069-sales-returns.md), for the credit notes that take its
 * value off an invoice (docs/architecture/adr/ADR-070-sales-credit-notes.md).
 *
 * @param live    not cancelled
 * @param replace the customer wanted it again, so it was shipped again and is not credited
 */
public record ReturnView(String returnId, String returnNumber, String partnerId, String shipmentId, String shipmentLineId,
                         String itemId, BigDecimal quantity, LocalDate returnedOn, String reason, boolean live, boolean replace) {
}
