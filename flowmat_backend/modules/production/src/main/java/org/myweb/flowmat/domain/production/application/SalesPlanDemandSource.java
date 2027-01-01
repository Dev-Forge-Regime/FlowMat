package org.myweb.flowmat.domain.production.application;

import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.production.application.publicapi.PlanDemandSource;
import org.myweb.flowmat.domain.sales.application.publicapi.OrderLineDemandQuery;
import org.springframework.stereotype.Component;

/** Lines of confirmed sales orders as demands a plan is confirmed for (docs/architecture/adr/ADR-055-order-to-plan.md decision 3). */
@Component
@RequiredArgsConstructor
class SalesPlanDemandSource implements PlanDemandSource {
    /** As work orders keep it. */
    static final String TYPE = "sales_order_line";

    private final OrderLineDemandQuery orderLines;

    @Override
    public String type() {
        return TYPE;
    }

    @Override
    public Optional<PlanDemand> find(String projectId, String demandId) {
        return orderLines.findOpen(projectId, demandId)
            .map(line -> new PlanDemand(line.orderLineId(), line.itemId(), line.label(), line.dueDate()));
    }
}
