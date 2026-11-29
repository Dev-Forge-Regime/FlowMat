package org.myweb.flowmat.domain.sales.application;

import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.production.application.publicapi.PlanDemandSource;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrder;
import org.myweb.flowmat.domain.sales.repository.SalesOrderLineRepository;
import org.myweb.flowmat.domain.sales.repository.SalesOrderRepository;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Sales order lines as demands a production plan is confirmed for (docs/architecture/adr/ADR-055-order-to-plan.md decision 3):
 * a line of a confirmed order of the project. Production asks; sales answers, so production does not depend on sales.
 */
@Component
@RequiredArgsConstructor
class SalesPlanDemandSource implements PlanDemandSource {
    static final String TYPE = "sales_order_line";

    private final SalesOrderRepository orders;
    private final SalesOrderLineRepository lines;

    @Override
    public String type() {
        return TYPE;
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<PlanDemand> find(String projectId, String demandId) {
        return lines.findById(demandId).flatMap(line -> orders.findById(line.getSalesOrderId())
            .filter(order -> order.getProjectId().equals(projectId) && SalesOrder.CONFIRMED.equals(order.getStatus()))
            .map(order -> new PlanDemand(line.getLineId(), line.getItemId(), order.getOrderNumber() + " line " + line.getLineNo(),
                order.getDueDate())));
    }
}
