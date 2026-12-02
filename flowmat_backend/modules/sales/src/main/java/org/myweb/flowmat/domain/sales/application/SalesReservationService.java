package org.myweb.flowmat.domain.sales.application;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.inventory.application.publicapi.LotQuery;
import org.myweb.flowmat.domain.inventory.application.publicapi.LotView;
import org.myweb.flowmat.domain.inventory.application.publicapi.StockMovementCommand;
import org.myweb.flowmat.domain.inventory.application.publicapi.StockMovementCommand.Kind;
import org.myweb.flowmat.domain.inventory.application.publicapi.StockMovementCommand.StockMovement;
import org.myweb.flowmat.domain.inventory.application.publicapi.StockView;
import org.myweb.flowmat.domain.inventory.application.publicapi.StockViewQuery;
import org.myweb.flowmat.domain.production.application.publicapi.WorkOrderQuery;
import org.myweb.flowmat.domain.production.application.publicapi.WorkOrderQuery.WorkOrderOutput;
import org.myweb.flowmat.domain.production.application.publicapi.WorkOrderView;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesReservationReleaseRequest;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesReservationRequest;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesShipmentLineRequest;
import org.myweb.flowmat.domain.sales.api.dto.response.ReservationOptionsResponse;
import org.myweb.flowmat.domain.sales.api.dto.response.SalesOrderResponse;
import org.myweb.flowmat.domain.sales.api.dto.response.ShippingOptionsResponse;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrder;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderLine;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderReservation;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderReservationRequest;
import org.myweb.flowmat.domain.sales.repository.SalesOrderLineRepository;
import org.myweb.flowmat.domain.sales.repository.SalesOrderRepository;
import org.myweb.flowmat.domain.sales.repository.SalesOrderReservationRepository;
import org.myweb.flowmat.domain.sales.repository.SalesOrderReservationRequestRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Stock held for lines of confirmed sales orders (docs/architecture/adr/ADR-066-sales-order-reservations.md), such as the LOT a
 * line's work order made, so no other order or work order takes it. Stock is held and given back through inventory's public
 * command only (reserve and release), in the same transaction, under the order's row lock; inventory refuses what would break a
 * stock invariant, and this refuses before it what sales must not hold.
 */
@Service
@RequiredArgsConstructor
public class SalesReservationService {
    private static final String AVAILABLE = "available";
    private static final Set<String> MADE_BY = Set.of("draft", "approved", "in_progress", "completed");
    private static final int MAX_NOTE = 500;
    private static final int MAX_REQUEST_ID = 100;
    private static final int MAX_LINES = 200;
    private static final int MAX_INTEGER_DIGITS = 10;
    private static final int SCALE = 4;

    private final SalesOrderRepository orders;
    private final SalesOrderLineRepository orderLines;
    private final SalesOrderReservationRepository reservations;
    private final SalesOrderReservationRequestRepository requests;
    private final SalesReservations holding;
    private final ShippedQuantities shipped;
    private final SalesOrderService orderService;
    private final StockViewQuery stock;
    private final LotQuery lots;
    private final WorkOrderQuery workOrders;
    private final StockMovementCommand movements;
    private final ProjectCalendarQuery calendar;
    private final ProjectAccess access;
    private final IdGenerator ids;

    /**
     * For each line of the order, what it can still hold (ordered, less shipped and held) and the stock it can hold: records of its
     * item a shipment could take today, those whose LOT the line's own work orders made first, then earliest expiry, then oldest.
     */
    @Transactional(readOnly = true)
    public ReservationOptionsResponse options(String salesOrderId) {
        SalesOrder order = orders.findById(salesOrderId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectReadAccess(order.getProjectId());
        List<SalesOrderLine> lines = orderLines.findAllBySalesOrderIdOrderByLineNo(order.getSalesOrderId());
        Map<String, BigDecimal> sent = shipped.byOrderLine(List.of(order.getSalesOrderId()));
        Map<String, BigDecimal> held = holding.heldByLine(List.of(order.getSalesOrderId()));
        Map<String, Set<String>> made = madeLots(order.getProjectId(), lines);
        Set<String> itemIds = lines.stream().map(SalesOrderLine::getItemId).collect(Collectors.toSet());
        List<StockView> records = stock.projectStocks(order.getProjectId()).stream()
            .filter(one -> itemIds.contains(one.itemId()) && AVAILABLE.equals(one.inventoryStatus())
                && one.availableQuantity() != null && one.availableQuantity().signum() > 0)
            .toList();
        Map<String, LotView> lotsById = lots.findLots(records.stream().map(StockView::lotId).filter(Objects::nonNull).distinct().toList());
        LocalDate today = calendar.today(order.getProjectId());
        Map<String, BigDecimal> left = new HashMap<>();
        List<ReservationOptionsResponse.OrderLine> shown = new ArrayList<>();
        for (SalesOrderLine line : lines) {
            BigDecimal done = sent.getOrDefault(line.getLineId(), BigDecimal.ZERO);
            BigDecimal holds = held.getOrDefault(line.getLineId(), BigDecimal.ZERO);
            BigDecimal open = line.getQuantity().subtract(done).subtract(holds).max(BigDecimal.ZERO);
            Set<String> ours = made.getOrDefault(line.getLineId(), Set.of());
            List<ReservationOptionsResponse.Stock> options = records.stream()
                .filter(one -> one.itemId().equals(line.getItemId()))
                .filter(one -> one.lotId() == null || usable(lotsById.get(one.lotId()), today))
                .sorted(Comparator.comparing((StockView one) -> one.lotId() == null || !ours.contains(one.lotId()))
                    .thenComparing(one -> expiry(lotsById, one), Comparator.nullsLast(Comparator.naturalOrder()))
                    .thenComparing(StockView::createdAt, Comparator.nullsLast(Comparator.naturalOrder()))
                    .thenComparing(StockView::inventoryId))
                .map(one -> new ReservationOptionsResponse.Stock(one.inventoryId(), one.location(), one.lotId(),
                    one.lotId() == null || lotsById.get(one.lotId()) == null ? null : lotsById.get(one.lotId()).lotNo(),
                    expiry(lotsById, one), one.availableQuantity(), one.lotId() != null && ours.contains(one.lotId())))
                .toList();
            List<ShippingOptionsResponse.Pick> picks = new ArrayList<>();
            BigDecimal toPick = open;
            for (ReservationOptionsResponse.Stock option : options) {
                if (toPick.signum() <= 0) {
                    break;
                }
                BigDecimal free = left.computeIfAbsent(option.inventoryId(), id -> option.availableQuantity());
                BigDecimal take = free.min(toPick);
                if (take.signum() > 0) {
                    picks.add(new ShippingOptionsResponse.Pick(option.inventoryId(), take));
                    left.put(option.inventoryId(), free.subtract(take));
                    toPick = toPick.subtract(take);
                }
            }
            shown.add(new ReservationOptionsResponse.OrderLine(line.getLineId(), line.getLineNo(), line.getItemId(), line.getItemCode(),
                line.getItemName(), line.getUnitCode(), line.getQuantity(), scaled(done), scaled(holds), scaled(open), options, picks));
        }
        return new ReservationOptionsResponse(order.getSalesOrderId(), order.getOrderNumber(), shown);
    }

    /**
     * Holds stock for lines of a confirmed order, one reserve movement per line (ADR-066 decisions 1-2, 5). A line holds at most
     * what is left to ship of it; a second hold on the same record adds to the line's reservation there. The same request id
     * answers the order as it is, so a repeat after a lost answer holds no more.
     */
    @Transactional
    public SalesOrderResponse reserve(SalesReservationRequest request) {
        if (request == null) {
            throw bad("Send the stock to hold.");
        }
        SalesOrder order = orders.findForUpdate(required(request.salesOrderId(), "salesOrderId"))
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        String projectId = order.getProjectId();
        access.requireProjectWriteAccess(projectId);
        String requestId = text(required(request.requestId(), "requestId"), "requestId", MAX_REQUEST_ID);
        SalesOrderReservationRequest earlier = requests.findById(new SalesOrderReservationRequest.Key(projectId, requestId)).orElse(null);
        if (earlier != null) {
            if (!earlier.getSalesOrderId().equals(order.getSalesOrderId())) {
                throw new BusinessException(ErrorCode.CONFLICT, "This request id already held stock for another order.");
            }
            return orderService.get(order.getSalesOrderId());
        }
        if (!SalesOrder.CONFIRMED.equals(order.getStatus())) {
            throw new BusinessException(ErrorCode.CONFLICT, order.getOrderNumber() + " is " + order.getStatus()
                + "; only a confirmed order holds stock.");
        }
        List<SalesShipmentLineRequest> typed = request.lines() == null ? List.of() : request.lines();
        if (typed.isEmpty()) {
            throw bad("Hold stock for at least one line.");
        }
        if (typed.size() > MAX_LINES) {
            throw bad("A reservation has at most " + MAX_LINES + " lines.");
        }
        Map<String, SalesOrderLine> linesById = orderLines.findAllBySalesOrderIdOrderByLineNo(order.getSalesOrderId()).stream()
            .collect(Collectors.toMap(SalesOrderLine::getLineId, Function.identity(), (one, other) -> one, LinkedHashMap::new));
        Map<String, BigDecimal> used = new HashMap<>(shipped.byOrderLine(List.of(order.getSalesOrderId())));
        holding.heldByLine(List.of(order.getSalesOrderId())).forEach((lineId, held) -> used.merge(lineId, held, BigDecimal::add));
        List<SalesOrderLine> lineOf = new ArrayList<>();
        List<BigDecimal> quantities = new ArrayList<>();
        Set<String> pairs = new HashSet<>();
        for (int i = 0; i < typed.size(); i++) {
            SalesShipmentLineRequest line = typed.get(i);
            if (line == null) {
                throw bad("Line " + (i + 1) + " is empty.");
            }
            SalesOrderLine orderLine = linesById.get(required(line.orderLineId(), "orderLineId"));
            if (orderLine == null) {
                throw bad("Line " + (i + 1) + ": choose a line of " + order.getOrderNumber() + ".");
            }
            if (!pairs.add(orderLine.getLineId() + "|" + required(line.inventoryId(), "inventoryId"))) {
                throw bad("Line " + (i + 1) + ": that stock record is already in this request for the same order line.");
            }
            BigDecimal quantity = quantity(line.quantity(), i + 1);
            BigDecimal total = used.getOrDefault(orderLine.getLineId(), BigDecimal.ZERO).add(quantity);
            if (total.compareTo(orderLine.getQuantity()) > 0) {
                BigDecimal open = orderLine.getQuantity().subtract(used.getOrDefault(orderLine.getLineId(), BigDecimal.ZERO)).max(BigDecimal.ZERO);
                throw new BusinessException(ErrorCode.CONFLICT, order.getOrderNumber() + " line " + orderLine.getLineNo() + " ("
                    + orderLine.getItemCode() + "): only " + plain(open) + " is left to hold.");
            }
            used.put(orderLine.getLineId(), total);
            lineOf.add(orderLine);
            quantities.add(quantity);
        }
        // Lock the records of each item before reading them, so the checks below hold until the reserves are written.
        Map<String, StockView> records = new HashMap<>();
        for (String itemId : lineOf.stream().map(SalesOrderLine::getItemId).distinct().sorted().toList()) {
            stock.lockItemStock(projectId, itemId).forEach(one -> records.put(one.inventoryId(), one));
        }
        Map<String, LotView> lotsById = lots.findLots(records.values().stream().map(StockView::lotId).filter(Objects::nonNull).distinct().toList());
        LocalDate today = calendar.today(projectId);
        Map<String, BigDecimal> taken = new HashMap<>();
        List<StockView> from = new ArrayList<>();
        for (int i = 0; i < typed.size(); i++) {
            SalesOrderLine orderLine = lineOf.get(i);
            StockView record = records.get(typed.get(i).inventoryId().trim());
            String where = "Line " + (i + 1) + " (" + orderLine.getItemCode() + ")";
            if (record == null || !record.itemId().equals(orderLine.getItemId())) {
                throw bad(where + ": choose a stock record of " + orderLine.getItemCode() + " in this project.");
            }
            if (!AVAILABLE.equals(record.inventoryStatus())) {
                throw new BusinessException(ErrorCode.CONFLICT, where + ": the stock at " + place(record) + " is quarantined.");
            }
            if (record.lotId() != null) {
                LotView lot = lotsById.get(record.lotId());
                if (lot == null || !lot.usable()) {
                    throw new BusinessException(ErrorCode.CONFLICT, where + ": LOT " + (lot == null ? record.lotId() : lot.lotNo())
                        + " cannot be held while it is " + (lot == null ? "unknown" : lot.lotStatus()) + ".");
                }
                if (lot.isExpiredOn(today)) {
                    throw new BusinessException(ErrorCode.CONFLICT, where + ": LOT " + lot.lotNo() + " expired on " + lot.expiryDate() + ".");
                }
            }
            BigDecimal wanted = taken.getOrDefault(record.inventoryId(), BigDecimal.ZERO).add(quantities.get(i));
            if (wanted.compareTo(record.availableQuantity()) > 0) {
                throw new BusinessException(ErrorCode.CONFLICT, where + ": only " + plain(record.availableQuantity())
                    + " is available at " + place(record) + ".");
            }
            taken.put(record.inventoryId(), wanted);
            from.add(record);
        }

        String actor = access.requireCurrentUserId();
        for (int i = 0; i < typed.size(); i++) {
            SalesOrderLine orderLine = lineOf.get(i);
            StockView record = from.get(i);
            BigDecimal quantity = quantities.get(i);
            SalesOrderReservation reservation = reservations.findByOrderLineIdAndInventoryId(orderLine.getLineId(), record.inventoryId())
                .orElse(null);
            if (reservation == null) {
                reservation = new SalesOrderReservation();
                reservation.setReservationId(ids.generate());
                reservation.setProjectId(projectId);
                reservation.setSalesOrderId(order.getSalesOrderId());
                reservation.setOrderLineId(orderLine.getLineId());
                reservation.setItemId(orderLine.getItemId());
                reservation.setInventoryId(record.inventoryId());
                reservation.setLotId(record.lotId());
                reservation.setLotNo(record.lotId() == null || lotsById.get(record.lotId()) == null ? null : lotsById.get(record.lotId()).lotNo());
                reservation.setLocation(record.location());
                reservation.setReservedQuantity(quantity);
                reservation.setShippedQuantity(BigDecimal.ZERO.setScale(SCALE));
                reservation.setReleasedQuantity(BigDecimal.ZERO.setScale(SCALE));
                reservation.setCreatedBy(actor);
                reservation.setCreatedAt(SalesReservations.now());
            } else {
                reservation.setReservedQuantity(reservation.getReservedQuantity().add(quantity));
            }
            reservation.setUpdatedAt(SalesReservations.now());
            reservations.saveAndFlush(reservation);
            movements.apply(new StockMovement(record.inventoryId(), Kind.RESERVE, BigDecimal.ZERO, quantity, SalesReservations.REFERENCE,
                reservation.getReservationId(), "Held for " + order.getOrderNumber() + " line " + orderLine.getLineNo() + " ("
                    + order.getPartnerName() + ")", "sales-reservation:" + requestId + ":" + (i + 1), actor));
        }
        SalesOrderReservationRequest answered = new SalesOrderReservationRequest();
        answered.setProjectId(projectId);
        answered.setRequestId(requestId);
        answered.setSalesOrderId(order.getSalesOrderId());
        answered.setCreatedAt(SalesReservations.now());
        requests.saveAndFlush(answered);
        return orderService.get(order.getSalesOrderId());
    }

    /** Gives back what a reservation still holds, saying why if wanted (ADR-066 decision 4). A repeat answers the order as it is. */
    @Transactional
    public SalesOrderResponse release(String reservationId, SalesReservationReleaseRequest request) {
        String orderId = reservations.findOrderIdOf(reservationId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        SalesOrder order = orders.findForUpdate(orderId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(order.getProjectId());
        String reason = request == null ? null : text(request.reason(), "reason", MAX_NOTE);
        // Loaded only under the order's lock, so what a shipment took since is seen.
        SalesOrderReservation reservation = reservations.findById(reservationId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        holding.release(reservation, "Released from " + order.getOrderNumber() + (reason == null ? "" : ": " + reason),
            access.requireCurrentUserId());
        return orderService.get(order.getSalesOrderId());
    }

    /** The LOTs the line's work orders made, by line id (ADR-065 decision 3). */
    private Map<String, Set<String>> madeLots(String projectId, List<SalesOrderLine> lines) {
        if (lines.isEmpty()) {
            return Map.of();
        }
        Map<String, List<WorkOrderView>> made = workOrders.findByDemand(projectId, SalesPlanDemandSource.TYPE,
            lines.stream().map(SalesOrderLine::getLineId).toList());
        List<String> ids = made.values().stream().flatMap(List::stream).filter(view -> MADE_BY.contains(view.workOrderStatus()))
            .map(WorkOrderView::workOrderId).toList();
        Map<String, WorkOrderOutput> outputs = ids.isEmpty() ? Map.of() : workOrders.findOutputs(projectId, ids);
        Map<String, Set<String>> lotsByLine = new HashMap<>();
        made.forEach((lineId, views) -> views.forEach(view -> {
            WorkOrderOutput output = outputs.get(view.workOrderId());
            if (output != null) {
                lotsByLine.computeIfAbsent(lineId, id -> new HashSet<>()).addAll(output.lotIds());
            }
        }));
        return lotsByLine;
    }

    private static boolean usable(LotView lot, LocalDate today) {
        return lot != null && lot.usable() && !lot.isExpiredOn(today);
    }

    private static LocalDate expiry(Map<String, LotView> lotsById, StockView record) {
        LotView lot = record.lotId() == null ? null : lotsById.get(record.lotId());
        return lot == null ? null : lot.expiryDate();
    }

    private static String place(StockView record) {
        return record.location() == null || record.location().isBlank() ? "no location" : record.location();
    }

    private static BigDecimal quantity(BigDecimal value, int lineNo) {
        String where = "Line " + lineNo + ": quantity";
        if (value == null) {
            throw bad(where + " is required.");
        }
        if (value.signum() <= 0) {
            throw bad(where + " must be more than 0.");
        }
        BigDecimal plain = value.stripTrailingZeros();
        if (plain.scale() > SCALE) {
            throw bad(where + " has more than four decimals.");
        }
        if (plain.precision() - plain.scale() > MAX_INTEGER_DIGITS) {
            throw bad(where + " has more than " + MAX_INTEGER_DIGITS + " digits before the decimal point.");
        }
        return value.setScale(SCALE, RoundingMode.UNNECESSARY);
    }

    private static BigDecimal scaled(BigDecimal value) {
        return value.setScale(SCALE, RoundingMode.HALF_UP);
    }

    private static String plain(BigDecimal value) {
        return value.stripTrailingZeros().toPlainString();
    }

    private static String required(String value, String field) {
        if (value == null || value.isBlank()) {
            throw bad(field + " is required.");
        }
        return value.trim();
    }

    private static String text(String value, String field, int max) {
        StorableText.require(value, field);
        String trimmed = value == null || value.isBlank() ? null : value.trim();
        if (trimmed != null && trimmed.length() > max) {
            throw bad(field + " must be at most " + max + " characters.");
        }
        return trimmed;
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
