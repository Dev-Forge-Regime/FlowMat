package org.myweb.flowmat.domain.production.application;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogItemView;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogQuery;
import org.myweb.flowmat.domain.catalog.application.publicapi.UnitConversion;
import org.myweb.flowmat.domain.production.application.publicapi.WorkOrderDueView;
import org.myweb.flowmat.domain.production.application.publicapi.WorkOrderQuery;
import org.myweb.flowmat.domain.production.application.publicapi.WorkOrderView;
import org.myweb.flowmat.domain.production.domain.entity.ProductionRun;
import org.myweb.flowmat.domain.production.domain.entity.ProductionRunItem;
import org.myweb.flowmat.domain.production.domain.entity.WorkOrder;
import org.myweb.flowmat.domain.production.domain.enums.WorkOrderStatus;
import org.myweb.flowmat.domain.production.repository.ProductionRunItemRepository;
import org.myweb.flowmat.domain.production.repository.ProductionRunRepository;
import org.myweb.flowmat.domain.production.repository.WorkOrderRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class WorkOrderQueryImpl implements WorkOrderQuery {

    private static final String NOT_DELETED = "N";

    private final WorkOrderRepository workOrderRepository;
    private final WorkOrderOptionalItems optionalItems;
    private final ProductionRunRepository runs;
    private final ProductionRunItemRepository runItems;
    private final CatalogQuery catalog;
    private final UnitConversion units;

    @Override
    public Optional<WorkOrderView> findProjectWorkOrder(String projectId, String workOrderId) {
        return workOrderRepository.findByWorkOrderIdAndDeletedYn(workOrderId, NOT_DELETED)
            .filter(order -> Objects.equals(projectId, order.getProjectId()))
            .map(order -> view(order, optionalItems.of(order.getWorkOrderId())));
    }

    @Override
    public Map<String, WorkOrderView> findWorkOrders(Collection<String> workOrderIds) {
        if (workOrderIds.isEmpty()) {
            // Unlike Map.of(), an empty map answers a lookup of a null id with null, as the collected map does.
            return Collections.emptyMap();
        }
        Map<String, List<String>> picks = optionalItems.of(workOrderIds);
        return workOrderRepository.findAllById(workOrderIds).stream()
            .collect(Collectors.toMap(WorkOrder::getWorkOrderId,
                order -> view(order, picks.getOrDefault(order.getWorkOrderId(), List.of()))));
    }

    @Override
    public Map<String, List<WorkOrderView>> findByDemand(String projectId, String demandType, Collection<String> demandIds) {
        if (projectId == null || demandType == null || demandIds.isEmpty()) {
            return Collections.emptyMap();
        }
        List<WorkOrder> found = workOrderRepository.findAllByProjectIdAndDemandTypeAndDemandIdInAndDeletedYn(projectId, demandType,
            demandIds, NOT_DELETED);
        Map<String, List<String>> picks = optionalItems.of(found.stream().map(WorkOrder::getWorkOrderId).toList());
        return found.stream()
            .sorted(java.util.Comparator.comparing(WorkOrder::getWorkOrderNumber, java.util.Comparator.nullsLast(java.util.Comparator.naturalOrder())))
            .collect(Collectors.groupingBy(WorkOrder::getDemandId, java.util.LinkedHashMap::new,
                Collectors.mapping(order -> view(order, picks.getOrDefault(order.getWorkOrderId(), List.of())), Collectors.toList())));
    }

    @Override
    public Map<String, WorkOrderOutput> findOutputs(String projectId, Collection<String> workOrderIds) {
        if (projectId == null || workOrderIds.isEmpty()) {
            return Collections.emptyMap();
        }
        Map<String, WorkOrder> orders = workOrderRepository.findAllById(workOrderIds).stream()
            .filter(order -> projectId.equals(order.getProjectId()) && NOT_DELETED.equals(order.getDeletedYn()))
            .collect(Collectors.toMap(WorkOrder::getWorkOrderId, order -> order));
        if (orders.isEmpty()) {
            return Collections.emptyMap();
        }
        Map<String, CatalogItemView> items = catalog.findItems(orders.values().stream().map(WorkOrder::getTargetItemId)
            .filter(Objects::nonNull).distinct().toList());
        UnitConversion.Table table = units.table();
        Map<String, BigDecimal> made = new HashMap<>();
        Map<String, Set<String>> lots = new HashMap<>();
        // Only physical production counts: a simulation, test or dry run moves no stock (AGENTS.md, ledger rules).
        for (ProductionRun run : runs.findAllByWorkOrderIdInAndDeletedYn(orders.keySet(), NOT_DELETED)) {
            WorkOrder order = orders.get(run.getWorkOrderId());
            if (order == null || !"actual".equals(run.getRunType()) || "cancelled".equalsIgnoreCase(run.getRunStatus())) {
                continue;
            }
            CatalogItemView item = items.get(order.getTargetItemId());
            for (ProductionRunItem recording : runItems.findAllByProductionRunIdOrderByProductionRunItemIdAsc(run.getProductionRunId())) {
                if (!"output".equals(recording.getDirection()) || recording.isCancelled() || recording.getActualQty() == null
                    || item == null || !item.itemId().equals(recording.getItemId())) {
                    continue;
                }
                try {
                    made.merge(order.getWorkOrderId(), table.toItemUnit(recording.getActualQty(), recording.getUnit(), item.unitId())
                        .quantity(), BigDecimal::add);
                } catch (BusinessException unconvertible) {
                    continue;
                }
                if (recording.getLotId() != null) {
                    lots.computeIfAbsent(order.getWorkOrderId(), id -> new LinkedHashSet<>()).add(recording.getLotId());
                }
            }
        }
        return made.entrySet().stream().collect(Collectors.toMap(Map.Entry::getKey,
            entry -> new WorkOrderOutput(entry.getKey(), entry.getValue(), lots.getOrDefault(entry.getKey(), Set.of()))));
    }

    @Override
    public List<WorkOrderDueView> findDueBy(Collection<String> projectIds, OffsetDateTime until) {
        if (projectIds.isEmpty()) {
            return List.of();
        }
        return workOrderRepository.findAllByProjectIdInAndDeletedYnAndPlannedEndAtLessThanEqual(projectIds, NOT_DELETED, until)
            .stream()
            .filter(order -> WorkOrderStatus.fromCode(order.getWorkOrderStatus()).acceptsRuns())
            .map(order -> new WorkOrderDueView(order.getWorkOrderId(), order.getProjectId(), order.getWorkOrderNumber(),
                order.getWorkOrderTitle(), order.getPlannedEndAt()))
            .toList();
    }

    private static WorkOrderView view(WorkOrder order, List<String> optionalItemIds) {
        WorkOrderStatus status = WorkOrderStatus.fromCode(order.getWorkOrderStatus());
        return new WorkOrderView(order.getWorkOrderId(), order.getProjectId(), order.getWorkOrderNumber(),
            order.getWorkOrderStatus(), status.acceptsRuns(), status.canTransitionTo(WorkOrderStatus.CANCELLED), order.getBomId(),
            order.getTargetItemId(), order.getTargetQuantity(), order.getPlannedStartAt(), optionalItemIds);
    }
}
