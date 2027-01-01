package org.myweb.flowmat.domain.sales.application;

import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.application.publicapi.OrderLineDemandQuery;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrder;
import org.myweb.flowmat.domain.sales.repository.SalesOrderLineRepository;
import org.myweb.flowmat.domain.sales.repository.SalesOrderRepository;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
@RequiredArgsConstructor
class OrderLineDemandQueryImpl implements OrderLineDemandQuery {

    private final SalesOrderRepository orders;
    private final SalesOrderLineRepository lines;

    @Override
    @Transactional(readOnly = true)
    public Optional<OrderLineDemand> findOpen(String projectId, String orderLineId) {
        return lines.findById(orderLineId).flatMap(line -> orders.findById(line.getSalesOrderId())
            .filter(order -> order.getProjectId().equals(projectId) && SalesOrder.CONFIRMED.equals(order.getStatus()))
            .map(order -> new OrderLineDemand(line.getLineId(), line.getItemId(), order.getOrderNumber() + " line " + line.getLineNo(),
                order.getDueDate())));
    }
}
