package org.myweb.flowmat.domain.sales.application;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogItemView;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogQuery;
import org.myweb.flowmat.domain.inventory.application.publicapi.LotQuery;
import org.myweb.flowmat.domain.inventory.application.publicapi.LotView;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.domain.purchasing.application.publicapi.ComingPurchaseQuery;
import org.myweb.flowmat.domain.sales.api.dto.response.ProjectedStockResponse;
import org.myweb.flowmat.domain.sales.api.dto.response.ProjectedStockResponse.Move;
import org.myweb.flowmat.domain.sales.api.dto.response.ProjectedStockResponse.Window;
import org.myweb.flowmat.domain.sales.application.StockTimeline.Shelf;
import org.myweb.flowmat.domain.sales.application.publicapi.WorkOrderStockSource.ItemWork;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrder;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderLine;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderReservation;
import org.myweb.flowmat.domain.sales.repository.SalesOrderLineRepository;
import org.myweb.flowmat.domain.sales.repository.SalesOrderRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * An item's stock over the days ahead and the first day a quantity can be promised
 * (docs/architecture/adr/ADR-114-projected-stock.md). Worked out when read; nothing is held or made by reading it.
 */
@Service
@RequiredArgsConstructor
public class ProjectedStockService {
    private static final int SCALE = 4;
    private static final String ORDER = "order";
    private static final String PURCHASE = "purchase";
    private static final String WORK_ORDER = "work_order";

    private final SalesOrderRepository orders;
    private final SalesOrderLineRepository lines;
    private final ShippedQuantities shipped;
    private final SalesReservations holding;
    private final PlanSuggestionService plans;
    private final MadeForOrders production;
    private final LotQuery lots;
    private final ComingPurchaseQuery purchases;
    private final CatalogQuery catalog;
    private final ProjectCalendarQuery calendar;
    private final ProjectAccess access;

    @Transactional(readOnly = true)
    public ProjectedStockResponse projected(String projectId, String itemId, BigDecimal quantity) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        CatalogItemView item = catalog.findProjectItem(project, required(itemId, "itemId"))
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND, "The item was not found in this project."));
        if (quantity != null && quantity.signum() <= 0) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "quantity must be greater than 0.");
        }
        LocalDate today = calendar.today(project);
        List<Shelf> shelf = plans.freeRecords(project, Set.of(item.itemId()), today).stream()
            .map(one -> new Shelf(one.lot() == null ? null : one.lot().lotId(), one.lot() == null ? null : one.lot().lotNo(),
                one.lot() == null ? null : one.lot().expiryDate(), scaled(one.quantity())))
            .toList();
        BigDecimal available = shelf.stream().map(Shelf::quantity).reduce(BigDecimal.ZERO, BigDecimal::add);

        Open open = openLines(project, item.itemId());
        ItemWork work = production.itemWork(project, item.itemId(), today);
        List<Move> dated = new ArrayList<>(leaving(project, open, today));
        work.needs().forEach(need -> dated.add(new Move(WORK_ORDER, need.workOrderId(), need.workOrderNumber(), need.workOrderTitle(),
            need.neededOn(), need.plannedOn(), scaled(need.quantity().negate()), null)));
        List<Move> uncertain = new ArrayList<>();
        for (var line : purchases.coming(project, item.itemId())) {
            boolean counts = line.expectedDate() != null && !line.expectedDate().isBefore(today);
            (counts ? dated : uncertain).add(new Move(PURCHASE, line.purchaseOrderId(), line.orderNumber(), line.supplierName(),
                counts ? line.expectedDate() : null, line.expectedDate(), scaled(line.quantity()), null));
        }
        // What is made for an open order line is already off that line's need (decision 3); the rest is only shown.
        Set<String> openLineIds = open.lines().stream().map(SalesOrderLine::getLineId).collect(Collectors.toSet());
        work.outputs().stream().filter(output -> output.orderLineId() == null || !openLineIds.contains(output.orderLineId()))
            .forEach(output -> uncertain.add(new Move(WORK_ORDER, output.workOrderId(), output.workOrderNumber(), output.workOrderTitle(),
                null, output.plannedEndOn(), scaled(output.quantity()), null)));
        // What arrives on a day is there for what leaves that day.
        dated.sort(Comparator.comparing(Move::date).thenComparing(move -> move.quantity().signum() < 0)
            .thenComparing(Move::kind).thenComparing(Move::number, DocumentNumbers.ORDER));
        uncertain.sort(Comparator.comparing(Move::kind).thenComparing(Move::number, DocumentNumbers.ORDER));

        StockTimeline timeline = new StockTimeline(today, shelf, dated);
        StockTimeline.Walk walk = timeline.walk();
        List<Window> windows = quantity == null ? List.of() : timeline.windows(quantity);
        return new ProjectedStockResponse(item.itemId(), item.itemCode(), item.itemName(), item.unitCode(), today, scaled(available),
            walk.moves(), uncertain, walk.shortOn(), quantity, windows.isEmpty() ? null : windows.getFirst().from(), windows,
            work.unreadable());
    }

    /** The project's confirmed orders by id, and their lines of the item with something left to send. */
    private record Open(Map<String, SalesOrder> orders, Map<String, BigDecimal> sent, List<SalesOrderLine> lines) {
    }

    private Open openLines(String project, String itemId) {
        Map<String, SalesOrder> confirmed = orders.findAllByProjectId(project).stream()
            .filter(order -> SalesOrder.CONFIRMED.equals(order.getStatus()))
            .collect(Collectors.toMap(SalesOrder::getSalesOrderId, Function.identity()));
        if (confirmed.isEmpty()) {
            return new Open(Map.of(), Map.of(), List.of());
        }
        Map<String, BigDecimal> sent = shipped.byOrderLine(confirmed.keySet());
        return new Open(confirmed, sent, lines.findAllBySalesOrderIdIn(confirmed.keySet()).stream()
            .filter(line -> line.getItemId().equals(itemId)
                && line.getQuantity().compareTo(sent.getOrDefault(line.getLineId(), BigDecimal.ZERO)) > 0)
            .toList());
    }

    /**
     * What confirmed orders will still take from free stock: less what each line holds in LOTs that are still good on its day, and
     * what its own work orders will make.
     */
    private List<Move> leaving(String project, Open open, LocalDate today) {
        if (open.lines().isEmpty()) {
            return List.of();
        }
        Map<String, List<SalesOrderReservation>> held = holding.holding(open.orders().keySet());
        Map<String, LotView> heldLots = lots.findLots(open.lines().stream()
            .flatMap(line -> held.getOrDefault(line.getLineId(), List.of()).stream())
            .map(SalesOrderReservation::getLotId).filter(Objects::nonNull).distinct().toList());
        Map<String, BigDecimal> making = plans.coming(project, open.lines());
        List<Move> moves = new ArrayList<>();
        for (SalesOrderLine line : open.lines()) {
            SalesOrder order = open.orders().get(line.getSalesOrderId());
            LocalDate due = line.dueOn(order);
            LocalDate leavesOn = due == null || due.isBefore(today) ? today : due;
            BigDecimal holds = held.getOrDefault(line.getLineId(), List.of()).stream()
                .filter(one -> one.getLotId() == null || !heldLots.containsKey(one.getLotId())
                    || !heldLots.get(one.getLotId()).isExpiredOn(leavesOn))
                .map(SalesOrderReservation::held).reduce(BigDecimal.ZERO, BigDecimal::add);
            BigDecimal need = line.getQuantity().subtract(open.sent().getOrDefault(line.getLineId(), BigDecimal.ZERO))
                .subtract(holds).subtract(making.getOrDefault(line.getLineId(), BigDecimal.ZERO));
            if (need.signum() > 0) {
                moves.add(new Move(ORDER, order.getSalesOrderId(), order.getOrderNumber(), order.getPartnerName(),
                    leavesOn, due, scaled(need.negate()), null));
            }
        }
        return moves;
    }

    private static BigDecimal scaled(BigDecimal value) {
        return value.setScale(SCALE, RoundingMode.HALF_UP);
    }

    private static String required(String value, String field) {
        if (value == null || value.isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, field + " is required.");
        }
        return value.trim();
    }
}
