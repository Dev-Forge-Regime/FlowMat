package org.myweb.flowmat.domain.production.application;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.production.application.publicapi.RunUnitCostQuery;
import org.myweb.flowmat.domain.production.application.publicapi.WorkOrderCancellation;
import org.myweb.flowmat.domain.production.application.publicapi.WorkOrderQuery;
import org.myweb.flowmat.domain.sales.application.publicapi.MadeUnitCostSource;
import org.myweb.flowmat.domain.sales.application.publicapi.OrderProduction;
import org.springframework.stereotype.Component;

/** Answers sales about the work orders made for its order lines and what their runs cost, from production's own contracts. */
@Component
@RequiredArgsConstructor
class SalesOrderProduction implements OrderProduction, MadeUnitCostSource {

    private final WorkOrderQuery workOrders;
    private final WorkOrderCancellation cancellation;
    private final RunUnitCostQuery runCosts;

    @Override
    public Map<String, List<LineWorkOrder>> findByOrderLines(String projectId, Collection<String> orderLineIds) {
        return workOrders.findByDemand(projectId, SalesPlanDemandSource.TYPE, orderLineIds).entrySet().stream()
            .collect(Collectors.toMap(Map.Entry::getKey, entry -> entry.getValue().stream()
                .map(view -> new LineWorkOrder(view.workOrderId(), view.workOrderNumber(), view.workOrderStatus(), view.cancellable(),
                    view.targetQuantity()))
                .toList()));
    }

    @Override
    public Map<String, LineOutput> findOutputs(String projectId, Collection<String> workOrderIds) {
        return workOrders.findOutputs(projectId, workOrderIds).entrySet().stream()
            .collect(Collectors.toMap(Map.Entry::getKey,
                entry -> new LineOutput(entry.getValue().producedQuantity(), entry.getValue().lotIds())));
    }

    @Override
    public void cancelForOrderLines(String projectId, Collection<String> orderLineIds, Collection<String> workOrderIds) {
        cancellation.cancelForDemands(projectId, SalesPlanDemandSource.TYPE, orderLineIds, workOrderIds);
    }

    @Override
    public Map<String, MadeUnitCost> unitCosts(String projectId, Collection<String> productionRunIds) {
        return runCosts.unitCosts(projectId, productionRunIds).entrySet().stream()
            .collect(Collectors.toMap(Map.Entry::getKey, entry -> new MadeUnitCost(entry.getValue().mainItemId(),
                entry.getValue().perUnit(), entry.getValue().unknownInputLotNos())));
    }
}
