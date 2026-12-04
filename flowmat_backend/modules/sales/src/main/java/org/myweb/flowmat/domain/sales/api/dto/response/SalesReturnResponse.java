package org.myweb.flowmat.domain.sales.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;

/** A customer return of part of a shipment line, and the stock record it went back into (ADR-069). */
public record SalesReturnResponse(String returnId, String projectId, String returnNumber, String status, String salesOrderId,
                                  String orderNumber, String shipmentId, String shipmentNumber, String shipmentLineId,
                                  String orderLineId, String itemId, String itemCode, String itemName, String unitCode,
                                  String inventoryId, String lotNo, String location, BigDecimal quantity, boolean replace,
                                  LocalDate returnedOn, String reason, String createdBy, OffsetDateTime createdAt, String cancelledBy,
                                  OffsetDateTime cancelledAt, String cancelReason) {
}
