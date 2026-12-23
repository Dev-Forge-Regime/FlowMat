package org.myweb.flowmat.domain.production.application;

import java.util.Collection;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.production.application.publicapi.WorkOrderCancellation;
import org.myweb.flowmat.domain.production.domain.entity.WorkOrder;
import org.myweb.flowmat.domain.production.repository.WorkOrderRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
class WorkOrderCancellationImpl implements WorkOrderCancellation {

    private final WorkOrderRepository workOrders;
    private final WorkOrderService workOrderService;

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void cancelForDemands(String projectId, String demandType, Collection<String> demandIds, Collection<String> workOrderIds) {
        List<String> chosen = workOrderIds.stream().distinct().sorted().toList();
        // Every order is locked, in one order, before the first cancel takes the project's allocation lock.
        for (String workOrderId : chosen) {
            WorkOrder order = workOrders.findForUpdate(workOrderId).orElse(null);
            if (order == null || !order.getProjectId().equals(projectId) || !demandType.equals(order.getDemandType())
                || !demandIds.contains(order.getDemandId())) {
                throw new BusinessException(ErrorCode.BAD_REQUEST, "Choose work orders made for this order.");
            }
        }
        chosen.forEach(workOrderService::cancelWorkOrder);
    }
}
