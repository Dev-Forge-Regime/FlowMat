package org.myweb.flowmat.domain.sales.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * What a line of a confirmed order still needs made (docs/architecture/adr/ADR-065-order-plan-suggestions.md): what is left to
 * ship, less the stock it holds (ADR-066), what its open work orders will still make and the free stock it is first in line for;
 * {@code toPlan} is the rest.
 */
public record PlanSuggestionResponse(String salesOrderId, String orderNumber, String partnerName, LocalDate dueDate, String lineId,
                                     int lineNo, String itemId, String itemCode, String itemName, String unitCode, BigDecimal quantity,
                                     BigDecimal shippedQuantity, BigDecimal leftToShip, BigDecimal reservedQuantity, BigDecimal openWorkOrderQuantity,
                                     BigDecimal fromStock, BigDecimal toPlan) {
}
