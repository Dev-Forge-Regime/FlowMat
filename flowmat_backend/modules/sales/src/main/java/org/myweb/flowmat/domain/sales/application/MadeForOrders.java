package org.myweb.flowmat.domain.sales.application;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.application.publicapi.MadeUnitCostSource;
import org.myweb.flowmat.domain.sales.application.publicapi.MadeUnitCostSource.MadeUnitCost;
import org.myweb.flowmat.domain.sales.application.publicapi.OrderProduction;
import org.myweb.flowmat.domain.sales.application.publicapi.OrderProduction.LineOutput;
import org.myweb.flowmat.domain.sales.application.publicapi.OrderProduction.LineWorkOrder;
import org.myweb.flowmat.domain.sales.application.publicapi.WorkOrderStockSource;
import org.myweb.flowmat.domain.sales.application.publicapi.WorkOrderStockSource.ItemWork;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

/**
 * What was made for orders, as sales uses it. Without a module that makes things, no line has a work order, no work order can be
 * chosen to cancel, and a LOT that names a run has no known cost.
 */
@Component
@RequiredArgsConstructor
class MadeForOrders {

    private final ObjectProvider<OrderProduction> production;
    private final ObjectProvider<MadeUnitCostSource> unitCosts;
    private final ObjectProvider<WorkOrderStockSource> itemStock;

    Map<String, List<LineWorkOrder>> findByOrderLines(String projectId, Collection<String> orderLineIds) {
        OrderProduction made = production.getIfAvailable();
        return made == null ? Map.of() : made.findByOrderLines(projectId, orderLineIds);
    }

    Map<String, LineOutput> findOutputs(String projectId, Collection<String> workOrderIds) {
        OrderProduction made = production.getIfAvailable();
        return made == null ? Map.of() : made.findOutputs(projectId, workOrderIds);
    }

    void cancelForOrderLines(String projectId, Collection<String> orderLineIds, Collection<String> workOrderIds) {
        OrderProduction made = production.getIfAvailable();
        if (made == null) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "Choose work orders made for this order.");
        }
        made.cancelForOrderLines(projectId, orderLineIds, workOrderIds);
    }

    Map<String, MadeUnitCost> unitCosts(String projectId, Collection<String> productionRunIds) {
        MadeUnitCostSource costs = unitCosts.getIfAvailable();
        return costs == null ? Map.of() : costs.unitCosts(projectId, productionRunIds);
    }

    ItemWork itemWork(String projectId, String itemId, LocalDate today) {
        WorkOrderStockSource source = itemStock.getIfAvailable();
        return source == null ? ItemWork.NONE : source.itemWork(projectId, itemId, today);
    }
}
