package org.myweb.flowmat.domain.sales.application;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.inventory.application.publicapi.LotQuery;
import org.myweb.flowmat.domain.inventory.application.publicapi.LotView;
import org.myweb.flowmat.domain.inventory.application.publicapi.StockView;
import org.myweb.flowmat.domain.inventory.application.publicapi.StockViewQuery;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.domain.sales.api.dto.response.PlanSuggestionResponse;
import org.myweb.flowmat.domain.sales.application.publicapi.OrderProduction.LineOutput;
import org.myweb.flowmat.domain.sales.application.publicapi.OrderProduction.LineWorkOrder;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrder;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderLine;
import org.myweb.flowmat.domain.sales.repository.SalesOrderLineRepository;
import org.myweb.flowmat.domain.sales.repository.SalesOrderRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Which lines of confirmed orders still need production (docs/architecture/adr/ADR-065-order-plan-suggestions.md). Worked out
 * when read, never kept: the project's open lines take, earliest due first, the stock they hold (ADR-066), what their own open
 * work orders will still make and then the free stock of their item that can be shipped; what is left is to plan. Nothing is made or held by reading it.
 */
@Service
@RequiredArgsConstructor
public class PlanSuggestionService {
    private static final int SCALE = 4;
    private static final String AVAILABLE = "available";
    static final Set<String> OPEN_WORK_ORDERS = Set.of("draft", "approved", "in_progress");

    private final SalesOrderRepository orders;
    private final SalesOrderLineRepository lines;
    private final ShippedQuantities shipped;
    private final SalesReservations holding;
    private final MadeForOrders madeForOrders;
    private final StockViewQuery stock;
    private final LotQuery lots;
    private final ProjectCalendarQuery calendar;
    private final ProjectAccess access;

    /**
     * The open lines of the project's confirmed orders, in the order they take stock (due date, then number and line); an order
     * keeps only its own lines, worked out against the whole project so another order due sooner is served first.
     */
    @Transactional(readOnly = true)
    public List<PlanSuggestionResponse> suggest(String projectId, String salesOrderId) {
        if (projectId == null || projectId.isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        String project = projectId.trim();
        access.requireProjectReadAccess(project);
        return suggestions(project, salesOrderId == null || salesOrderId.isBlank() ? null : salesOrderId.trim());
    }

    /** The same lines without an access check, for a caller that checks who sees them (OrderConfirmedPlanNotice). */
    @Transactional(readOnly = true)
    public List<PlanSuggestionResponse> suggestions(String project, String only) {
        Map<String, SalesOrder> confirmed = orders.findAllByProjectId(project).stream()
            .filter(order -> SalesOrder.CONFIRMED.equals(order.getStatus()))
            .collect(Collectors.toMap(SalesOrder::getSalesOrderId, Function.identity()));
        if (confirmed.isEmpty()) {
            return List.of();
        }
        Map<String, BigDecimal> sent = shipped.byOrderLine(confirmed.keySet());
        List<SalesOrderLine> open = lines.findAllBySalesOrderIdIn(confirmed.keySet()).stream()
            .filter(line -> line.getQuantity().compareTo(sent.getOrDefault(line.getLineId(), BigDecimal.ZERO)) > 0)
            .sorted(Comparator.comparing((SalesOrderLine line) -> line.dueOn(confirmed.get(line.getSalesOrderId())),
                    Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparing(line -> confirmed.get(line.getSalesOrderId()).getOrderNumber())
                .thenComparingInt(SalesOrderLine::getLineNo))
            .toList();
        if (open.isEmpty()) {
            return List.of();
        }

        Map<String, BigDecimal> held = holding.heldByLine(confirmed.keySet());
        Map<String, BigDecimal> coming = coming(project, open);
        Map<String, BigDecimal> free = freeStock(project, open.stream().map(SalesOrderLine::getItemId).collect(Collectors.toSet()));
        List<PlanSuggestionResponse> shown = new ArrayList<>();
        for (SalesOrderLine line : open) {
            SalesOrder order = confirmed.get(line.getSalesOrderId());
            BigDecimal done = sent.getOrDefault(line.getLineId(), BigDecimal.ZERO);
            BigDecimal left = line.getQuantity().subtract(done);
            BigDecimal reserved = held.getOrDefault(line.getLineId(), BigDecimal.ZERO).min(left);
            BigDecimal fromWorkOrders = coming.getOrDefault(line.getLineId(), BigDecimal.ZERO).min(left.subtract(reserved));
            BigDecimal need = left.subtract(reserved).subtract(fromWorkOrders);
            BigDecimal inStock = free.getOrDefault(line.getItemId(), BigDecimal.ZERO);
            BigDecimal take = inStock.min(need).max(BigDecimal.ZERO);
            free.put(line.getItemId(), inStock.subtract(take));
            if (only != null && !only.equals(order.getSalesOrderId())) {
                continue;
            }
            shown.add(new PlanSuggestionResponse(order.getSalesOrderId(), order.getOrderNumber(), order.getPartnerName(),
                line.dueOn(order), line.getLineId(), line.getLineNo(), line.getItemId(), line.getItemCode(), line.getItemName(),
                line.getUnitCode(), scaled(line.getQuantity()), scaled(done), scaled(left), scaled(reserved), scaled(fromWorkOrders), scaled(take),
                scaled(need.subtract(take))));
        }
        return shown;
    }

    /**
     * What the open work orders made for each line will still make, by line id: their target less what they have made, which is
     * in stock already. A completed or cancelled work order brings nothing more.
     */
    Map<String, BigDecimal> coming(String projectId, List<SalesOrderLine> open) {
        Map<String, List<LineWorkOrder>> made = madeForOrders.findByOrderLines(projectId,
            open.stream().map(SalesOrderLine::getLineId).toList());
        List<LineWorkOrder> live = made.values().stream().flatMap(List::stream)
            .filter(view -> OPEN_WORK_ORDERS.contains(view.workOrderStatus()) && view.targetQuantity() != null)
            .toList();
        Map<String, LineOutput> outputs = live.isEmpty() ? Map.of()
            : madeForOrders.findOutputs(projectId, live.stream().map(LineWorkOrder::workOrderId).toList());
        Map<String, BigDecimal> coming = new HashMap<>();
        made.forEach((lineId, views) -> views.stream()
            .filter(view -> OPEN_WORK_ORDERS.contains(view.workOrderStatus()) && view.targetQuantity() != null)
            .forEach(view -> {
                LineOutput output = outputs.get(view.workOrderId());
                BigDecimal still = view.targetQuantity().subtract(output == null ? BigDecimal.ZERO : output.producedQuantity());
                coming.merge(lineId, still.max(BigDecimal.ZERO), BigDecimal::add);
            }));
        return coming;
    }

    /** The project's stock of these items that a shipment could take today, by item: as shipping options count it (ADR-054). */
    Map<String, BigDecimal> freeStock(String projectId, Set<String> itemIds) {
        Map<String, BigDecimal> free = new HashMap<>();
        freeRecords(projectId, itemIds, calendar.today(projectId)).forEach(one -> free.merge(one.itemId(), one.quantity(), BigDecimal::add));
        return free;
    }

    /** The same stock record by record, oldest first, with its LOT; {@code lot} is null for stock without one. */
    List<FreeRecord> freeRecords(String projectId, Set<String> itemIds, LocalDate today) {
        List<StockView> records = stock.projectStocks(projectId).stream()
            .filter(one -> itemIds.contains(one.itemId()) && AVAILABLE.equals(one.inventoryStatus())
                && one.availableQuantity() != null && one.availableQuantity().signum() > 0)
            .toList();
        Map<String, LotView> lotsById = lots.findLots(records.stream().map(StockView::lotId).filter(Objects::nonNull).distinct().toList());
        List<FreeRecord> free = new ArrayList<>();
        for (StockView record : records) {
            LotView lot = record.lotId() == null ? null : lotsById.get(record.lotId());
            if (record.lotId() != null && (lot == null || !lot.usable() || lot.isExpiredOn(today))) {
                continue;
            }
            free.add(new FreeRecord(record.itemId(), lot, record.availableQuantity()));
        }
        return free;
    }

    record FreeRecord(String itemId, LotView lot, BigDecimal quantity) {
    }

    private static BigDecimal scaled(BigDecimal value) {
        return value.setScale(SCALE, RoundingMode.HALF_UP);
    }
}
