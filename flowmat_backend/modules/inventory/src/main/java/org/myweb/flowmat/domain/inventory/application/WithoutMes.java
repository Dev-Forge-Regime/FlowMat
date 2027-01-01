package org.myweb.flowmat.domain.inventory.application;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.myweb.flowmat.domain.inventory.application.publicapi.LotReceiptChecks;
import org.myweb.flowmat.domain.inventory.application.publicapi.PickWorkOrders;
import org.myweb.flowmat.domain.inventory.application.publicapi.WorkOrderAllocations;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Fallback;

/**
 * What inventory asks production and quality, answered when neither is there (docs/architecture/adr/ADR-110-erp-extraction-plan.md
 * decision 1): there are no work orders, so none has stock allocated, and no item has a receipt check. Each gives way to the
 * module's own implementation.
 */
@Configuration
class WithoutMes {

    @Bean
    @Fallback
    PickWorkOrders noWorkOrders() {
        return new PickWorkOrders() {
            @Override
            public Optional<PickWorkOrder> findProjectWorkOrder(String projectId, String workOrderId) {
                return Optional.empty();
            }

            @Override
            public Map<String, PickWorkOrder> findWorkOrders(Collection<String> workOrderIds) {
                return Map.of();
            }
        };
    }

    @Bean
    @Fallback
    WorkOrderAllocations noAllocations() {
        return new WorkOrderAllocations() {
            @Override
            public List<OpenAllocation> lockOpen(String projectId, String workOrderId) {
                throw noWorkOrder();
            }

            @Override
            public LockedAllocation lock(String projectId, String workOrderId, String allocationId) {
                throw noWorkOrder();
            }

            @Override
            public void move(String projectId, String workOrderId, String allocationId, String sourceInventoryId,
                             String destinationInventoryId, BigDecimal quantity) {
                throw noWorkOrder();
            }

            private BusinessException noWorkOrder() {
                return new BusinessException(ErrorCode.NOT_FOUND, "The work order was not found in this project.");
            }
        };
    }

    @Bean
    @Fallback
    LotReceiptChecks noReceiptChecks() {
        return new LotReceiptChecks() {
            @Override
            public Set<String> checkedItems(String projectId) {
                return Set.of();
            }

            @Override
            public Map<String, Open> open(Map<String, String> itemOfLot) {
                return Map.of();
            }
        };
    }
}
