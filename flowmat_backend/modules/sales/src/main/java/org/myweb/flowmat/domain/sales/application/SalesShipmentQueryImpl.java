package org.myweb.flowmat.domain.sales.application;

import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.application.publicapi.SalesShipmentQuery;
import org.myweb.flowmat.domain.sales.application.publicapi.ShipmentView;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrder;
import org.myweb.flowmat.domain.sales.domain.entity.SalesShipment;
import org.myweb.flowmat.domain.sales.domain.entity.SalesShipmentLine;
import org.myweb.flowmat.domain.sales.repository.SalesOrderRepository;
import org.myweb.flowmat.domain.sales.repository.SalesShipmentLineRepository;
import org.myweb.flowmat.domain.sales.repository.SalesShipmentRepository;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
class SalesShipmentQueryImpl implements SalesShipmentQuery {
    private final SalesShipmentRepository shipments;
    private final SalesShipmentLineRepository lines;
    private final SalesOrderRepository orders;

    @Override
    @Transactional(readOnly = true)
    public List<ShipmentView> find(String projectId, Collection<String> shipmentIds) {
        if (projectId == null || shipmentIds.isEmpty()) {
            return List.of();
        }
        return views(shipments.findAllById(shipmentIds).stream().filter(one -> projectId.equals(one.getProjectId())).toList());
    }

    @Override
    @Transactional(readOnly = true)
    public List<ShipmentView> shippedTo(String projectId, String partnerId) {
        if (projectId == null || partnerId == null) {
            return List.of();
        }
        Map<String, SalesOrder> byId = orders.findAllByProjectId(projectId).stream()
            .filter(order -> partnerId.equals(order.getPartnerId()))
            .collect(Collectors.toMap(SalesOrder::getSalesOrderId, Function.identity()));
        if (byId.isEmpty()) {
            return List.of();
        }
        return views(shipments.findAllBySalesOrderIdIn(byId.keySet()).stream()
            .filter(one -> SalesShipment.SHIPPED.equals(one.getStatus()))
            .sorted(Comparator.comparing(SalesShipment::getShipmentNumber, DocumentNumbers.ORDER).reversed())
            .toList());
    }

    private List<ShipmentView> views(List<SalesShipment> found) {
        if (found.isEmpty()) {
            return List.of();
        }
        Map<String, SalesOrder> byOrder = orders.findAllById(found.stream().map(SalesShipment::getSalesOrderId).distinct().toList()).stream()
            .collect(Collectors.toMap(SalesOrder::getSalesOrderId, Function.identity()));
        Map<String, List<SalesShipmentLine>> linesOf = lines.findAllByShipmentIdIn(found.stream().map(SalesShipment::getShipmentId).toList())
            .stream().collect(Collectors.groupingBy(SalesShipmentLine::getShipmentId));
        return found.stream().map(shipment -> {
            SalesOrder order = byOrder.get(shipment.getSalesOrderId());
            return new ShipmentView(shipment.getShipmentId(), shipment.getProjectId(), shipment.getShipmentNumber(), shipment.getStatus(),
                shipment.getSalesOrderId(), order == null ? null : order.getOrderNumber(), order == null ? null : order.getPartnerId(),
                order == null ? null : order.getPartnerName(), order == null ? null : order.getCustomerReference(), shipment.getShippedOn(),
                linesOf.getOrDefault(shipment.getShipmentId(), List.of()).stream()
                    .sorted(Comparator.comparingInt(SalesShipmentLine::getLineNo))
                    .map(line -> new ShipmentView.Line(line.getLineId(), line.getLineNo(), line.getItemId(), line.getItemCode(),
                        line.getItemName(), line.getUnitCode(), line.getQuantity(), line.getUnitPrice(),
                        line.getCustomerItemCode(), line.getCustomerItemName()))
                    .toList());
        }).toList();
    }
}
