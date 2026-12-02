package org.myweb.flowmat.domain.sales.api.dto.response;

import java.math.BigDecimal;

/** Stock a sales order line still holds on one record (docs/architecture/adr/ADR-066-sales-order-reservations.md). */
public record SalesOrderReservationView(String reservationId, String inventoryId, String lotId, String lotNo, String location,
                                        BigDecimal heldQuantity) {
}
