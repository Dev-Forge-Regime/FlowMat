package org.myweb.flowmat.domain.production.application;

import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.bom.application.publicapi.BomQuery;
import org.myweb.flowmat.domain.bom.application.publicapi.BomRequirement;
import org.myweb.flowmat.domain.inventory.application.publicapi.LotView;
import org.myweb.flowmat.domain.production.application.publicapi.WorkOrderQuery;
import org.myweb.flowmat.domain.production.application.publicapi.WorkOrderQuery.WorkOrderOutput;
import org.myweb.flowmat.domain.production.domain.entity.ProductionRun;
import org.myweb.flowmat.domain.production.domain.entity.StockAllocation;
import org.myweb.flowmat.domain.production.domain.entity.WorkOrder;
import org.myweb.flowmat.domain.production.domain.enums.WorkOrderStatus;
import org.myweb.flowmat.domain.production.repository.ProductionRunRepository;
import org.myweb.flowmat.domain.production.repository.StockAllocationRepository;
import org.myweb.flowmat.domain.production.repository.WorkOrderRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.domain.sales.application.publicapi.WorkOrderStockSource;
import org.myweb.flowmat.global.exception.BusinessException;
import org.springframework.stereotype.Component;

/**
 * Tells sales what open work orders will still take of an item and still make of it (docs/architecture/adr/ADR-114-projected-stock.md).
 * A need is worked out as the material requirements do (docs/domain/material-requirements.md): the BOM for target less finished
 * output, less what unfinished runs already put in; what is allocated to the work order comes off too, as it is out of free stock.
 */
@Component
@RequiredArgsConstructor
class SalesWorkOrderStock implements WorkOrderStockSource {
    private static final String NOT_DELETED = "N";
    private static final String OPEN = "open";
    /** As sales counts the work orders of its lines: what a draft will make is counted there, so what it takes is here. */
    private static final Set<WorkOrderStatus> OPEN_ORDERS =
        Set.of(WorkOrderStatus.DRAFT, WorkOrderStatus.APPROVED, WorkOrderStatus.IN_PROGRESS);

    private final WorkOrderRepository workOrders;
    private final ProductionRunRepository runs;
    private final StockAllocationRepository allocations;
    private final WorkOrderQuery query;
    private final OpenRunInputs openRunInputs;
    private final WorkOrderOptionalItems optionalItems;
    private final BomQuery boms;
    private final ProductionPlanningReferences references;
    private final ProjectCalendarQuery calendar;

    @Override
    public ItemWork itemWork(String projectId, String itemId, LocalDate today) {
        List<WorkOrder> open = workOrders.findAllByProjectIdAndDeletedYnOrderByCreatedAtDesc(projectId, NOT_DELETED).stream()
            .filter(order -> order.getTargetQuantity() != null && OPEN_ORDERS.contains(WorkOrderServiceImpl.status(order)))
            .toList();
        if (open.isEmpty()) {
            return ItemWork.NONE;
        }
        ZoneId zone = calendar.zone(projectId);
        List<String> unreadable = new ArrayList<>();
        List<Need> needs = needs(projectId, itemId, today, zone, open.stream().filter(order -> order.getBomId() != null).toList(), unreadable);
        return new ItemWork(needs, outputs(projectId, itemId, zone, open), unreadable.stream().sorted().toList());
    }

    private List<Need> needs(String projectId, String itemId, LocalDate today, ZoneId zone, List<WorkOrder> open, List<String> unreadable) {
        if (open.isEmpty()) {
            return List.of();
        }
        List<String> ids = open.stream().map(WorkOrder::getWorkOrderId).toList();
        List<ProductionRun> made = runs.findAllByWorkOrderIdInAndDeletedYn(ids, NOT_DELETED);
        Map<String, BigDecimal> produced = new HashMap<>();
        made.stream().filter(run -> run.affectsPhysicalState() && "finished".equalsIgnoreCase(run.getRunStatus()) && run.getActualOutputQty() != null)
            .forEach(run -> produced.merge(run.getWorkOrderId(), run.getActualOutputQty(), BigDecimal::add));
        Map<String, Map<String, BigDecimal>> used = openRunInputs.byOrder(made);
        Map<String, List<StockAllocation>> allocated = allocations.findAllByWorkOrderIdInAndStatus(ids, OPEN).stream()
            .collect(Collectors.groupingBy(StockAllocation::getWorkOrderId));
        Map<String, LotView> lots = references.lots(allocated.values().stream().flatMap(List::stream).map(StockAllocation::getLotId)
            .filter(Objects::nonNull).collect(Collectors.toSet())).stream().collect(Collectors.toMap(LotView::lotId, Function.identity()));
        Map<String, List<String>> picks = optionalItems.of(ids);
        BomQuery.RequirementsBatch batch = boms.requirementsBatch(projectId);
        batch.prefetch(open.stream().map(WorkOrder::getBomId).distinct().toList());

        List<Need> needs = new ArrayList<>();
        for (WorkOrder order : open) {
            BigDecimal remaining = order.getTargetQuantity().subtract(produced.getOrDefault(order.getWorkOrderId(), BigDecimal.ZERO));
            if (remaining.signum() <= 0) {
                continue;
            }
            LocalDate planned = day(order.getPlannedStartAt(), zone);
            BomRequirement requirement;
            try {
                requirement = batch.forRun(order.getBomId(), order.getTargetItemId(), remaining, planned,
                    picks.getOrDefault(order.getWorkOrderId(), List.of()));
            } catch (BusinessException exception) {
                unreadable.add(number(order));
                continue;
            }
            LocalDate neededOn = planned == null || planned.isBefore(today) ? today : planned;
            // In the run already, or kept for the order in a LOT that is still good that day.
            Map<String, BigDecimal> taken = new HashMap<>(used.getOrDefault(order.getWorkOrderId(), Map.of()));
            for (StockAllocation allocation : allocated.getOrDefault(order.getWorkOrderId(), List.of())) {
                LotView lot = allocation.getLotId() == null ? null : lots.get(allocation.getLotId());
                if (lot == null || !lot.isExpiredOn(neededOn)) {
                    taken.merge(allocation.getItemId(), allocation.remaining(), BigDecimal::add);
                }
            }
            BigDecimal need = stillNeeded(requirement, itemId, taken);
            if (need.signum() > 0) {
                needs.add(new Need(order.getWorkOrderId(), number(order), order.getWorkOrderTitle(), neededOn, planned, need));
            }
        }
        return needs;
    }

    /**
     * What the lines of the item need beyond {@code taken}. Each taken quantity covers one line only: a material's own goes to its
     * lines first, and what is left of a substitute's to the lines it may stand in for (ADR-032).
     */
    static BigDecimal stillNeeded(BomRequirement requirement, String itemId, Map<String, BigDecimal> taken) {
        Map<String, BigDecimal> left = new HashMap<>(taken);
        List<BigDecimal> unmet = new ArrayList<>();
        for (BomRequirement.Line line : requirement.lines()) {
            BigDecimal take = left.getOrDefault(line.childItemId(), BigDecimal.ZERO).min(line.requiredItemQuantity());
            left.merge(line.childItemId(), take.negate(), BigDecimal::add);
            unmet.add(line.requiredItemQuantity().subtract(take));
        }
        BigDecimal need = BigDecimal.ZERO;
        for (int at = 0; at < requirement.lines().size(); at++) {
            BomRequirement.Line line = requirement.lines().get(at);
            BigDecimal missing = unmet.get(at);
            for (BomRequirement.Substitute substitute : line.substitutes()) {
                BigDecimal held = left.getOrDefault(substitute.childItemId(), BigDecimal.ZERO);
                BigDecimal perUnit = substitute.mainPerUnit();
                if (missing.signum() <= 0 || held.signum() <= 0 || perUnit == null || perUnit.signum() <= 0) {
                    continue;
                }
                BigDecimal covers = held.multiply(perUnit);
                if (covers.compareTo(missing) <= 0) {
                    missing = missing.subtract(covers);
                    left.put(substitute.childItemId(), BigDecimal.ZERO);
                } else {
                    left.put(substitute.childItemId(), held.subtract(missing.divide(perUnit, MathContext.DECIMAL64)));
                    missing = BigDecimal.ZERO;
                }
            }
            if (line.childItemId().equals(itemId)) {
                need = need.add(missing);
            }
        }
        // Four decimals, as stock is kept; less than that is nothing.
        return need.setScale(4, RoundingMode.HALF_UP);
    }

    private List<Output> outputs(String projectId, String itemId, ZoneId zone, List<WorkOrder> open) {
        List<WorkOrder> making = open.stream().filter(order -> itemId.equals(order.getTargetItemId())).toList();
        Map<String, WorkOrderOutput> made = query.findOutputs(projectId, making.stream().map(WorkOrder::getWorkOrderId).toList());
        List<Output> outputs = new ArrayList<>();
        for (WorkOrder order : making) {
            WorkOrderOutput output = made.get(order.getWorkOrderId());
            BigDecimal still = order.getTargetQuantity().subtract(output == null ? BigDecimal.ZERO : output.producedQuantity());
            if (still.signum() > 0) {
                outputs.add(new Output(order.getWorkOrderId(), number(order), order.getWorkOrderTitle(), day(order.getPlannedEndAt(), zone),
                    SalesPlanDemandSource.TYPE.equals(order.getDemandType()) ? order.getDemandId() : null, still));
            }
        }
        return outputs;
    }

    private static LocalDate day(OffsetDateTime at, ZoneId zone) {
        return at == null ? null : at.toInstant().atZone(zone).toLocalDate();
    }

    private static String number(WorkOrder order) {
        return order.getWorkOrderNumber() == null ? order.getWorkOrderTitle() : order.getWorkOrderNumber();
    }
}
