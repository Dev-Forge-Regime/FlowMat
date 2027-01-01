package org.myweb.flowmat.domain.sales.application;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogItemView;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogQuery;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.domain.purchasing.application.publicapi.ComingPurchaseQuery;
import org.myweb.flowmat.domain.sales.api.dto.response.ProjectedStockResponse;
import org.myweb.flowmat.domain.sales.api.dto.response.ProjectedStockResponse.Move;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrder;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderLine;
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

    private final SalesOrderRepository orders;
    private final SalesOrderLineRepository lines;
    private final ShippedQuantities shipped;
    private final SalesReservations holding;
    private final PlanSuggestionService plans;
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
        BigDecimal available = plans.freeStock(project, Set.of(item.itemId())).getOrDefault(item.itemId(), BigDecimal.ZERO);

        List<Move> dated = new ArrayList<>(leaving(project, item.itemId(), today));
        List<Move> uncertain = new ArrayList<>();
        for (var line : purchases.coming(project, item.itemId())) {
            boolean counts = line.expectedDate() != null && !line.expectedDate().isBefore(today);
            (counts ? dated : uncertain).add(new Move(PURCHASE, line.purchaseOrderId(), line.orderNumber(), line.supplierName(),
                counts ? line.expectedDate() : null, line.expectedDate(), scaled(line.quantity()), null));
        }
        // What arrives on a day is there for what leaves that day.
        dated.sort(Comparator.comparing(Move::date).thenComparing(Move::kind, Comparator.reverseOrder())
            .thenComparing(Move::number, DocumentNumbers.ORDER));
        uncertain.sort(Comparator.comparing(Move::number, DocumentNumbers.ORDER));

        List<Move> moves = new ArrayList<>();
        TreeMap<LocalDate, BigDecimal> endOfDay = new TreeMap<>(Map.of(today, available));
        BigDecimal balance = available;
        for (Move move : dated) {
            balance = balance.add(move.quantity());
            endOfDay.put(move.date(), balance);
            moves.add(new Move(move.kind(), move.documentId(), move.number(), move.partnerName(), move.date(), move.documentDate(),
                move.quantity(), scaled(balance)));
        }
        LocalDate shortOn = endOfDay.entrySet().stream().filter(day -> day.getValue().signum() < 0).map(Map.Entry::getKey).findFirst().orElse(null);
        return new ProjectedStockResponse(item.itemId(), item.itemCode(), item.itemName(), item.unitCode(), today, scaled(available), moves,
            uncertain, shortOn, quantity, quantity == null ? null : earliest(endOfDay, quantity));
    }

    /**
     * The first day from which every day ends with at least the quantity, so that taking it then leaves no later order short; null
     * when even the last day does not.
     */
    private static LocalDate earliest(TreeMap<LocalDate, BigDecimal> endOfDay, BigDecimal quantity) {
        LocalDate found = null;
        for (Map.Entry<LocalDate, BigDecimal> day : endOfDay.descendingMap().entrySet()) {
            if (day.getValue().compareTo(quantity) < 0) {
                return found;
            }
            found = day.getKey();
        }
        return found;
    }

    /** What confirmed orders will still take from free stock: less what each line holds and what its own work orders will make. */
    private List<Move> leaving(String project, String itemId, LocalDate today) {
        Map<String, SalesOrder> confirmed = orders.findAllByProjectId(project).stream()
            .filter(order -> SalesOrder.CONFIRMED.equals(order.getStatus()))
            .collect(Collectors.toMap(SalesOrder::getSalesOrderId, Function.identity()));
        if (confirmed.isEmpty()) {
            return List.of();
        }
        Map<String, BigDecimal> sent = shipped.byOrderLine(confirmed.keySet());
        List<SalesOrderLine> open = lines.findAllBySalesOrderIdIn(confirmed.keySet()).stream()
            .filter(line -> line.getItemId().equals(itemId)
                && line.getQuantity().compareTo(sent.getOrDefault(line.getLineId(), BigDecimal.ZERO)) > 0)
            .toList();
        if (open.isEmpty()) {
            return List.of();
        }
        Map<String, BigDecimal> held = holding.heldByLine(confirmed.keySet());
        Map<String, BigDecimal> making = plans.coming(project, open);
        List<Move> moves = new ArrayList<>();
        for (SalesOrderLine line : open) {
            BigDecimal need = line.getQuantity().subtract(sent.getOrDefault(line.getLineId(), BigDecimal.ZERO))
                .subtract(held.getOrDefault(line.getLineId(), BigDecimal.ZERO)).subtract(making.getOrDefault(line.getLineId(), BigDecimal.ZERO));
            if (need.signum() > 0) {
                SalesOrder order = confirmed.get(line.getSalesOrderId());
                LocalDate due = order.getDueDate();
                moves.add(new Move(ORDER, order.getSalesOrderId(), order.getOrderNumber(), order.getPartnerName(),
                    due == null || due.isBefore(today) ? today : due, due, scaled(need.negate()), null));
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
