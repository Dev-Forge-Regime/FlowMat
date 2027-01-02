package org.myweb.flowmat.domain.sales.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

/** A shipment with what its delivery note shows (ADR-054 decisions 1 and 8). */
public record SalesShipmentResponse(String shipmentId, String projectId, String shipmentNumber, String status, String salesOrderId,
                                    String orderNumber, String partnerId, String partnerName, String customerReference,
                                    LocalDate shippedOn, String note, BigDecimal shipmentValue, List<Line> lines, String createdBy,
                                    OffsetDateTime createdAt, String cancelledBy, OffsetDateTime cancelledAt, String cancelReason,
                                    String creditOverrideBy, OffsetDateTime creditOverrideAt, String creditOverrideReason) {

    public record Line(String lineId, int lineNo, String orderLineId, String itemId, String itemCode, String itemName, String unitCode,
                       String inventoryId, String lotNo, String location, BigDecimal quantity, BigDecimal unitPrice, BigDecimal lineValue,
                       String customerItemCode, String customerItemName) {
    }
}
