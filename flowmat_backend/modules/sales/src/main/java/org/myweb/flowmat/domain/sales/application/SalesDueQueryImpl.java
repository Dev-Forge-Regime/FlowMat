package org.myweb.flowmat.domain.sales.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.application.publicapi.SalesDueQuery;
import org.myweb.flowmat.domain.sales.repository.SalesOrderLineRepository;
import org.myweb.flowmat.domain.sales.repository.SalesOrderRepository;
import org.myweb.flowmat.domain.sales.repository.SalesShipmentRepository;
import org.myweb.flowmat.global.util.InBatches;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
class SalesDueQueryImpl implements SalesDueQuery {
    private final SalesOrderRepository orders;
    private final SalesOrderLineRepository lines;
    private final SalesShipmentRepository shipments;

    @Override
    public List<OrderDue> ordersDue(String projectId, LocalDate until) {
        Map<String, BigDecimal> left = SalesOrderSearchService.leftToShip(lines.findConfirmedLines(projectId));
        return InBatches.of(left.keySet(), orders::findAllById).stream()
            .filter(order -> order.getDueDate() != null && !order.getDueDate().isAfter(until))
            .map(order -> new OrderDue(order.getSalesOrderId(), order.getOrderNumber(), order.getPartnerName(), order.getDueDate(),
                left.get(order.getSalesOrderId())))
            .toList();
    }

    @Override
    public List<OrderLeft> ordersLeft(String projectId) {
        Map<String, BigDecimal> left = SalesOrderSearchService.leftToShip(lines.findConfirmedLines(projectId));
        return InBatches.of(left.keySet(), orders::findAllById).stream()
            .map(order -> new OrderLeft(order.getSalesOrderId(), order.getPartnerId(), order.getDueDate(), left.get(order.getSalesOrderId())))
            .toList();
    }

    @Override
    public Set<String> shippedIds(String projectId) {
        return shipments.findShippedIds(projectId).stream().collect(Collectors.toSet());
    }
}
