package org.myweb.flowmat.domain.sales.application;

import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.application.publicapi.SalesOrderQuery;
import org.myweb.flowmat.domain.sales.application.publicapi.SalesOrderView;
import org.myweb.flowmat.domain.sales.repository.SalesOrderLineRepository;
import org.myweb.flowmat.domain.sales.repository.SalesOrderRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
class SalesOrderQueryImpl implements SalesOrderQuery {
    private final SalesOrderRepository orders;
    private final SalesOrderLineRepository lines;

    @Override
    @Transactional(readOnly = true)
    public Optional<SalesOrderView> find(String projectId, String salesOrderId) {
        if (projectId == null || salesOrderId == null) {
            return Optional.empty();
        }
        return orders.findById(salesOrderId)
            .filter(order -> order.getProjectId().equals(projectId))
            .map(order -> new SalesOrderView(order.getSalesOrderId(), order.getProjectId(), order.getOrderNumber(), order.getStatus(),
                order.getPartnerId(), order.getPartnerName(), order.getDueDate(),
                lines.findAllBySalesOrderIdOrderByLineNo(order.getSalesOrderId()).stream()
                    .map(line -> new SalesOrderView.Line(line.getLineId(), line.getLineNo(), line.getItemId(), line.getQuantity()))
                    .toList()));
    }
}
