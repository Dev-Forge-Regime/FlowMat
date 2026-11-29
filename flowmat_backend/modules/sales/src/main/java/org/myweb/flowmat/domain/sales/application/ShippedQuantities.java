package org.myweb.flowmat.domain.sales.application;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.domain.entity.SalesShipment;
import org.myweb.flowmat.domain.sales.domain.entity.SalesShipmentLine;
import org.myweb.flowmat.domain.sales.repository.SalesShipmentLineRepository;
import org.myweb.flowmat.domain.sales.repository.SalesShipmentRepository;
import org.springframework.stereotype.Component;

/**
 * How much of each sales order line has left, from the shipments that are not cancelled (ADR-054 decision 7). Worked out when
 * read, so there is one source for it.
 */
@Component
@RequiredArgsConstructor
class ShippedQuantities {
    private final SalesShipmentRepository shipments;
    private final SalesShipmentLineRepository lines;

    /** Shipped quantity by order line id, for the orders given; lines with nothing shipped are left out. */
    Map<String, BigDecimal> byOrderLine(Collection<String> salesOrderIds) {
        List<String> live = salesOrderIds.isEmpty() ? List.of() : shipments.findAllBySalesOrderIdIn(salesOrderIds).stream()
            .filter(shipment -> SalesShipment.SHIPPED.equals(shipment.getStatus()))
            .map(SalesShipment::getShipmentId)
            .toList();
        if (live.isEmpty()) {
            return Map.of();
        }
        return lines.findAllByShipmentIdIn(live).stream()
            .collect(Collectors.groupingBy(SalesShipmentLine::getOrderLineId,
                Collectors.reducing(BigDecimal.ZERO, SalesShipmentLine::getQuantity, BigDecimal::add)));
    }

    /** Whether the order has a shipment that is not cancelled. */
    boolean anyShipped(String salesOrderId) {
        return shipments.findAllBySalesOrderIdIn(List.of(salesOrderId)).stream()
            .anyMatch(shipment -> SalesShipment.SHIPPED.equals(shipment.getStatus()));
    }
}
