package org.myweb.flowmat.domain.sales.application;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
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
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.domain.sales.application.publicapi.ShipmentCancelGuard;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesShipmentCancelRequest;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesShipmentLineRequest;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesShipmentRequest;
import org.myweb.flowmat.domain.sales.api.dto.response.CreditCheckResponse;
import org.myweb.flowmat.domain.sales.api.dto.response.SalesShipmentResponse;
import org.myweb.flowmat.domain.sales.api.dto.response.ShippingOptionsResponse;
import org.myweb.flowmat.domain.sales.domain.entity.CustomerItemCode;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrder;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderLine;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderReservation;
import org.myweb.flowmat.domain.sales.domain.entity.SalesShipment;
import org.myweb.flowmat.domain.sales.domain.entity.SalesShipmentLine;
import org.myweb.flowmat.domain.sales.repository.SalesOrderLineRepository;
import org.myweb.flowmat.domain.sales.repository.SalesOrderRepository;
import org.myweb.flowmat.domain.sales.repository.SalesOrderReservationRepository;
import org.myweb.flowmat.domain.sales.repository.SalesShipmentLineRepository;
import org.myweb.flowmat.domain.sales.repository.SalesShipmentRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Shipments of confirmed sales orders (docs/architecture/adr/ADR-054-sales-shipments.md). Stock leaves through inventory's public
 * command only, one issue per shipment line, in the same transaction; inventory refuses what would break a stock invariant, and
 * this refuses before it what sales must not send (another item's stock, an unusable or expired LOT, more than was ordered).
 */
@Service
@RequiredArgsConstructor
public class SalesShipmentService {
    /** The ledger reference of the issue each shipment line makes. */
    public static final String REFERENCE = "sales_shipment_line";
    private static final String KEY = "sales-shipment|";
    private static final String AVAILABLE = "available";
    private static final int MAX_NOTE = 500;
    private static final int MAX_REQUEST_ID = 100;
    private static final int MAX_LINES = 200;
    private static final int MAX_INTEGER_DIGITS = 10;
    private static final int SCALE = 4;

    private final SalesShipmentRepository shipments;
    private final SalesShipmentLineRepository shipmentLines;
    private final SalesOrderRepository orders;
    private final SalesOrderLineRepository orderLines;
    private final CustomerCodes customerCodes;
    private final ShippedQuantities shipped;
    private final SalesReservations holding;
    private final SalesOrderReservationRepository reservations;
    private final org.myweb.flowmat.domain.sales.repository.SalesReturnRepository returns;
    private final StockViewQuery stock;
    private final LotQuery lots;
    private final StockMovementCommand movements;
    private final ProjectCalendarQuery calendar;
    private final ProjectAccess access;
    private final IdGenerator ids;
    private final List<ShipmentCancelGuard> cancelGuards;
    private final CreditLimits credit;

    /** Newest number first; an order keeps only its own. */
    @Transactional(readOnly = true)
    public List<SalesShipmentResponse> list(String projectId, String salesOrderId) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        List<SalesShipment> found = shipments.findAllByProjectId(project).stream()
            .filter(one -> salesOrderId == null || salesOrderId.isBlank() || salesOrderId.trim().equals(one.getSalesOrderId()))
            .sorted(Comparator.comparing(SalesShipment::getShipmentNumber, DocumentNumbers.ORDER).reversed())
            .toList();
        Map<String, SalesOrder> byOrder = orders.findAllById(found.stream().map(SalesShipment::getSalesOrderId).distinct().toList())
            .stream().collect(Collectors.toMap(SalesOrder::getSalesOrderId, Function.identity()));
        Map<String, List<SalesShipmentLine>> linesOf = found.isEmpty() ? Map.of()
            : shipmentLines.findAllByShipmentIdIn(found.stream().map(SalesShipment::getShipmentId).toList()).stream()
                .collect(Collectors.groupingBy(SalesShipmentLine::getShipmentId));
        return found.stream()
            .map(one -> response(one, byOrder.get(one.getSalesOrderId()), linesOf.getOrDefault(one.getShipmentId(), List.of()).stream()
                .sorted(Comparator.comparingInt(SalesShipmentLine::getLineNo)).toList()))
            .toList();
    }

    @Transactional(readOnly = true)
    public SalesShipmentResponse get(String shipmentId) {
        SalesShipment shipment = shipments.findById(shipmentId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectReadAccess(shipment.getProjectId());
        return response(shipment);
    }

    /**
     * For each line of the order, what is left to ship and the stock it can leave from: records of its item that are not
     * quarantined, have stock available to it (free, or held by this line, ADR-066) and a usable, unexpired LOT; those it holds
     * first, then earliest expiry, records without one after, oldest first within. The picks take what the line holds first, then
     * free stock earliest expiry first, not counting free stock already picked for an earlier line.
     */
    @Transactional(readOnly = true)
    public ShippingOptionsResponse options(String salesOrderId) {
        SalesOrder order = orders.findById(salesOrderId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectReadAccess(order.getProjectId());
        List<SalesOrderLine> lines = orderLines.findAllBySalesOrderIdOrderByLineNo(order.getSalesOrderId());
        Map<String, BigDecimal> sent = shipped.byOrderLine(List.of(order.getSalesOrderId()));
        Map<String, BigDecimal> heldOn = heldOn(holding.holding(List.of(order.getSalesOrderId())));
        Set<String> itemIds = lines.stream().map(SalesOrderLine::getItemId).collect(Collectors.toSet());
        List<StockView> records = stock.projectStocks(order.getProjectId()).stream()
            .filter(one -> itemIds.contains(one.itemId()) && AVAILABLE.equals(one.inventoryStatus()))
            .filter(one -> one.availableQuantity() != null && one.availableQuantity().signum() > 0
                || heldOn.keySet().stream().anyMatch(key -> key.endsWith("|" + one.inventoryId())))
            .toList();
        Map<String, LotView> lotsById = lots.findLots(records.stream().map(StockView::lotId).filter(Objects::nonNull).distinct().toList());
        LocalDate today = calendar.today(order.getProjectId());
        Map<String, BigDecimal> left = new HashMap<>();
        List<ShippingOptionsResponse.OrderLine> shown = new ArrayList<>();
        for (SalesOrderLine line : lines) {
            BigDecimal done = sent.getOrDefault(line.getLineId(), BigDecimal.ZERO);
            BigDecimal remaining = line.getQuantity().subtract(done).max(BigDecimal.ZERO);
            List<ShippingOptionsResponse.Stock> options = records.stream()
                .filter(one -> one.itemId().equals(line.getItemId()))
                .filter(one -> one.lotId() == null || shippable(lotsById.get(one.lotId()), today))
                .map(one -> {
                    BigDecimal ours = heldOn.getOrDefault(line.getLineId() + "|" + one.inventoryId(), BigDecimal.ZERO);
                    BigDecimal free = one.availableQuantity() == null ? BigDecimal.ZERO : one.availableQuantity().max(BigDecimal.ZERO);
                    return new ShippingOptionsResponse.Stock(one.inventoryId(), one.location(), one.lotId(),
                        one.lotId() == null || lotsById.get(one.lotId()) == null ? null : lotsById.get(one.lotId()).lotNo(),
                        expiry(lotsById, one), free.add(ours), ours);
                })
                .filter(one -> one.availableQuantity().signum() > 0)
                .sorted(Comparator.comparing((ShippingOptionsResponse.Stock one) -> one.heldForLine().signum() <= 0)
                    .thenComparing(ShippingOptionsResponse.Stock::expiryDate, Comparator.nullsLast(Comparator.naturalOrder()))
                    .thenComparing(one -> createdAt(records, one.inventoryId()), Comparator.nullsLast(Comparator.naturalOrder()))
                    .thenComparing(ShippingOptionsResponse.Stock::inventoryId))
                .toList();
            // What the line holds first; then free stock, which the lines share, earliest expiry first as without holds.
            Map<String, BigDecimal> taking = new LinkedHashMap<>();
            BigDecimal toPick = remaining;
            for (ShippingOptionsResponse.Stock option : options) {
                BigDecimal take = option.heldForLine().min(toPick);
                if (take.signum() > 0) {
                    taking.merge(option.inventoryId(), take, BigDecimal::add);
                    toPick = toPick.subtract(take);
                }
            }
            List<ShippingOptionsResponse.Stock> byExpiry = options.stream()
                .sorted(Comparator.comparing(ShippingOptionsResponse.Stock::expiryDate, Comparator.nullsLast(Comparator.naturalOrder()))
                    .thenComparing(one -> createdAt(records, one.inventoryId()), Comparator.nullsLast(Comparator.naturalOrder()))
                    .thenComparing(ShippingOptionsResponse.Stock::inventoryId))
                .toList();
            for (ShippingOptionsResponse.Stock option : byExpiry) {
                if (toPick.signum() <= 0) {
                    break;
                }
                BigDecimal free = left.computeIfAbsent(option.inventoryId(), id -> option.availableQuantity().subtract(option.heldForLine()));
                BigDecimal take = free.min(toPick);
                if (take.signum() > 0) {
                    taking.merge(option.inventoryId(), take, BigDecimal::add);
                    left.put(option.inventoryId(), free.subtract(take));
                    toPick = toPick.subtract(take);
                }
            }
            List<ShippingOptionsResponse.Pick> picks = taking.entrySet().stream()
                .map(entry -> new ShippingOptionsResponse.Pick(entry.getKey(), entry.getValue())).toList();
            shown.add(new ShippingOptionsResponse.OrderLine(line.getLineId(), line.getLineNo(), line.getItemId(), line.getItemCode(),
                line.getItemName(), line.getUnitCode(), line.getQuantity(), done, remaining, options, picks));
        }
        return new ShippingOptionsResponse(order.getSalesOrderId(), order.getOrderNumber(), shown);
    }

    /**
     * Ships lines of a confirmed order from stock records, one stock issue per line (ADR-054 decisions 1-3). A line takes first
     * what it holds on the record (ADR-066 decision 3), then free stock; the issue gives up that much of the reservation too. The
     * same request id answers the shipment it already made, so a repeat after a lost answer takes no more stock.
     */
    @Transactional
    public SalesShipmentResponse ship(SalesShipmentRequest request) {
        if (request == null) {
            throw bad("Send the shipment.");
        }
        SalesOrder order = orders.findForUpdate(required(request.salesOrderId(), "salesOrderId"))
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        String projectId = order.getProjectId();
        access.requireProjectWriteAccess(projectId);
        String requestId = text(required(request.requestId(), "requestId"), "requestId", MAX_REQUEST_ID);
        SalesShipment earlier = shipments.findByProjectIdAndRequestId(projectId, requestId).orElse(null);
        if (earlier != null) {
            if (!earlier.getSalesOrderId().equals(order.getSalesOrderId())) {
                throw new BusinessException(ErrorCode.CONFLICT, "This request id already made a shipment of another order.");
            }
            return response(earlier);
        }
        if (!SalesOrder.CONFIRMED.equals(order.getStatus())) {
            throw new BusinessException(ErrorCode.CONFLICT, order.getOrderNumber() + " is " + order.getStatus()
                + "; only a confirmed order ships.");
        }
        if (request.shippedOn() == null) {
            throw bad("shippedOn is required.");
        }
        if (request.shippedOn().isBefore(order.getOrderDate())) {
            throw bad("shippedOn cannot be before the order date " + order.getOrderDate() + ".");
        }
        List<SalesShipmentLineRequest> typed = request.lines() == null ? List.of() : request.lines();
        if (typed.isEmpty()) {
            throw bad("Ship at least one line.");
        }
        if (typed.size() > MAX_LINES) {
            throw bad("A shipment has at most " + MAX_LINES + " lines.");
        }
        Map<String, SalesOrderLine> orderLinesById = orderLines.findAllBySalesOrderIdOrderByLineNo(order.getSalesOrderId()).stream()
            .collect(Collectors.toMap(SalesOrderLine::getLineId, Function.identity(), (one, other) -> one, LinkedHashMap::new));
        Map<String, BigDecimal> sent = new HashMap<>(shipped.byOrderLine(List.of(order.getSalesOrderId())));
        List<SalesOrderLine> lineOf = new ArrayList<>();
        List<BigDecimal> quantities = new ArrayList<>();
        for (int i = 0; i < typed.size(); i++) {
            SalesShipmentLineRequest line = typed.get(i);
            if (line == null) {
                throw bad("Line " + (i + 1) + " is empty.");
            }
            SalesOrderLine orderLine = orderLinesById.get(required(line.orderLineId(), "orderLineId"));
            if (orderLine == null) {
                throw bad("Line " + (i + 1) + ": choose a line of " + order.getOrderNumber() + ".");
            }
            required(line.inventoryId(), "inventoryId");
            BigDecimal quantity = quantity(line.quantity(), i + 1);
            BigDecimal total = sent.getOrDefault(orderLine.getLineId(), BigDecimal.ZERO).add(quantity);
            if (total.compareTo(orderLine.getQuantity()) > 0) {
                BigDecimal open = orderLine.getQuantity().subtract(sent.getOrDefault(orderLine.getLineId(), BigDecimal.ZERO));
                throw new BusinessException(ErrorCode.CONFLICT, order.getOrderNumber() + " line " + orderLine.getLineNo() + " ("
                    + orderLine.getItemCode() + "): only " + open.stripTrailingZeros().toPlainString() + " is left to ship.");
            }
            sent.put(orderLine.getLineId(), total);
            lineOf.add(orderLine);
            quantities.add(quantity);
        }
        // 한도를 넘긴 고객에게는 이유가 있을 때만 보낸다(ADR-074). 같은 고객의 확정·출하는 하나씩 한다.
        orders.lockKey(CreditLimits.KEY + projectId + "|" + order.getPartnerId());
        CreditCheckResponse check = credit.standing(order);
        String overReason = null;
        if (check.over()) {
            overReason = Boolean.TRUE.equals(request.overCreditLimit()) ? text(request.creditReason(), "creditReason", MAX_NOTE) : null;
            if (overReason == null) {
                throw new BusinessException(ErrorCode.CONFLICT, order.getPartnerName() + " owes " + CreditLimits.won(check.total())
                    + " with its open orders, over its credit limit of " + CreditLimits.won(check.creditLimit())
                    + "; ship with a reason, or wait for payment.");
            }
        }
        // Lock the records of each item before reading them, so the checks below hold until the issues are written.
        Map<String, StockView> records = new HashMap<>();
        for (String itemId : lineOf.stream().map(SalesOrderLine::getItemId).distinct().sorted().toList()) {
            stock.lockItemStock(projectId, itemId).forEach(one -> records.put(one.inventoryId(), one));
        }
        Map<String, LotView> lotsById = lots.findLots(records.values().stream().map(StockView::lotId).filter(Objects::nonNull).distinct().toList());
        LocalDate today = calendar.today(projectId);
        // What each order line holds on each record, read under the order's lock; a line's shipment takes from it first.
        Map<String, SalesOrderReservation> holds = holding.holding(List.of(order.getSalesOrderId())).values().stream()
            .flatMap(List::stream)
            .collect(Collectors.toMap(one -> one.getOrderLineId() + "|" + one.getInventoryId(), Function.identity()));
        Map<String, BigDecimal> holdLeft = new HashMap<>();
        holds.forEach((key, one) -> holdLeft.put(key, one.held()));
        Map<String, BigDecimal> taken = new HashMap<>();
        List<StockView> from = new ArrayList<>();
        List<BigDecimal> fromHold = new ArrayList<>();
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
                        + " cannot be shipped while it is " + (lot == null ? "unknown" : lot.lotStatus()) + ".");
                }
                if (lot.isExpiredOn(today)) {
                    throw new BusinessException(ErrorCode.CONFLICT, where + ": LOT " + lot.lotNo() + " expired on " + lot.expiryDate() + ".");
                }
            }
            String pair = orderLine.getLineId() + "|" + record.inventoryId();
            BigDecimal ours = holdLeft.getOrDefault(pair, BigDecimal.ZERO);
            BigDecimal useHold = ours.min(quantities.get(i));
            BigDecimal wanted = taken.getOrDefault(record.inventoryId(), BigDecimal.ZERO).add(quantities.get(i).subtract(useHold));
            if (wanted.compareTo(record.availableQuantity().max(BigDecimal.ZERO)) > 0) {
                throw new BusinessException(ErrorCode.CONFLICT, where + ": only "
                    + record.availableQuantity().max(BigDecimal.ZERO).add(ours).stripTrailingZeros().toPlainString()
                    + " is available to it at " + place(record) + ".");
            }
            holdLeft.put(pair, ours.subtract(useHold));
            taken.put(record.inventoryId(), wanted);
            from.add(record);
            fromHold.add(useHold);
        }

        String actor = access.requireCurrentUserId();
        orders.lockKey(KEY + projectId);
        SalesShipment shipment = new SalesShipment();
        shipment.setShipmentId(ids.generate());
        shipment.setProjectId(projectId);
        shipment.setSalesOrderId(order.getSalesOrderId());
        shipment.setShipmentNumber(String.format(Locale.ROOT, "SH-%04d", shipments.countByProjectId(projectId) + 1));
        shipment.setStatus(SalesShipment.SHIPPED);
        shipment.setShippedOn(request.shippedOn());
        shipment.setNote(text(request.note(), "note", MAX_NOTE));
        shipment.setRequestId(requestId);
        shipment.setCreatedBy(actor);
        shipment.setCreatedAt(now());
        if (overReason != null) {
            shipment.setCreditOverrideBy(actor);
            shipment.setCreditOverrideAt(now());
            shipment.setCreditOverrideReason(overReason);
        }
        shipments.saveAndFlush(shipment);
        // The customer's codes as they are now: one written after the order was confirmed is on this note (ADR-119 decision 3).
        Map<String, CustomerItemCode> codes = customerCodes.of(projectId, order.getPartnerId(),
            lineOf.stream().map(SalesOrderLine::getItemId).distinct().toList());
        List<SalesShipmentLine> saved = new ArrayList<>();
        for (int i = 0; i < typed.size(); i++) {
            SalesOrderLine orderLine = lineOf.get(i);
            StockView record = from.get(i);
            SalesShipmentLine line = new SalesShipmentLine();
            line.setLineId(ids.generate());
            line.setShipmentId(shipment.getShipmentId());
            line.setLineNo(i + 1);
            line.setOrderLineId(orderLine.getLineId());
            line.setItemId(orderLine.getItemId());
            line.setItemCode(orderLine.getItemCode());
            line.setItemName(orderLine.getItemName());
            CustomerItemCode code = codes.get(orderLine.getItemId());
            line.setCustomerItemCode(code == null ? null : code.getCustomerItemCode());
            line.setCustomerItemName(code == null ? null : code.getCustomerItemName());
            line.setUnitCode(orderLine.getUnitCode());
            line.setInventoryId(record.inventoryId());
            line.setLotId(record.lotId());
            line.setLotNo(record.lotId() == null || lotsById.get(record.lotId()) == null ? null : lotsById.get(record.lotId()).lotNo());
            line.setLocation(record.location());
            line.setQuantity(quantities.get(i));
            line.setUnitPrice(orderLine.getUnitPrice());
            SalesOrderReservation reservation = fromHold.get(i).signum() > 0 ? holds.get(orderLine.getLineId() + "|" + record.inventoryId()) : null;
            line.setReservationId(reservation == null ? null : reservation.getReservationId());
            line.setReservedQuantity(reservation == null ? BigDecimal.ZERO.setScale(SCALE) : fromHold.get(i));
            if (reservation != null) {
                reservation.setShippedQuantity(reservation.getShippedQuantity().add(fromHold.get(i)));
                reservation.setUpdatedAt(now());
            }
            saved.add(line);
        }
        reservations.saveAllAndFlush(holds.values());
        shipmentLines.saveAllAndFlush(saved);
        for (SalesShipmentLine line : saved) {
            movements.apply(new StockMovement(line.getInventoryId(), Kind.ISSUE, line.getQuantity().negate(), line.getReservedQuantity().negate(), REFERENCE,
                line.getLineId(), "Shipped on " + shipment.getShipmentNumber() + " for " + order.getOrderNumber() + " to " + order.getPartnerName(),
                "sales-shipment-line:" + line.getLineId(), actor));
        }
        return response(shipment, order, saved);
    }

    /**
     * Cancels a shipment, saying why: inventory reverses its issues, checked against today's stock, and what a line took from its
     * order line's reservation is held again (ADR-066 decision 3). A repeat answers it as it is.
     */
    @Transactional
    public SalesShipmentResponse cancel(String shipmentId, SalesShipmentCancelRequest request) {
        SalesShipment shipment = shipments.findForUpdate(shipmentId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(shipment.getProjectId());
        if (SalesShipment.CANCELLED.equals(shipment.getStatus())) {
            return response(shipment);
        }
        String reason = request == null ? null : text(request.reason(), "reason", MAX_NOTE);
        if (reason == null) {
            throw bad("Say why the shipment is cancelled.");
        }
        // What came back from it is cancelled first, so its stock is not counted twice (ADR-069 decision 5).
        if (returns.findAllByShipmentLineIdIn(shipmentLines.findAllByShipmentIdOrderByLineNo(shipment.getShipmentId()).stream()
                .map(SalesShipmentLine::getLineId).toList()).stream().anyMatch(org.myweb.flowmat.domain.sales.domain.entity.SalesReturn::live)) {
            throw new BusinessException(ErrorCode.CONFLICT, shipment.getShipmentNumber() + " has returns; cancel them first.");
        }
        // A module holding something made from the shipment, such as an invoice, refuses first (ADR-056 decision 8).
        cancelGuards.forEach(guard -> guard.checkCancel(shipment.getProjectId(), shipment.getShipmentId()));
        // The order's reservations change below: take its lock, after the shipment's, as nothing locks them the other way round.
        orders.findForUpdate(shipment.getSalesOrderId()).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        String actor = access.requireCurrentUserId();
        for (SalesShipmentLine line : shipmentLines.findAllByShipmentIdOrderByLineNo(shipment.getShipmentId())) {
            movements.reverseMovementsOf(REFERENCE, line.getLineId(), "Shipment " + shipment.getShipmentNumber() + " cancelled: " + reason, actor);
            if (line.getReservationId() != null && line.getReservedQuantity().signum() > 0) {
                SalesOrderReservation reservation = reservations.findById(line.getReservationId())
                    .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
                reservation.setShippedQuantity(reservation.getShippedQuantity().subtract(line.getReservedQuantity()));
                reservation.setUpdatedAt(now());
                reservations.saveAndFlush(reservation);
            }
        }
        shipment.setStatus(SalesShipment.CANCELLED);
        shipment.setCancelledBy(actor);
        shipment.setCancelledAt(now());
        shipment.setCancelReason(reason);
        shipments.saveAndFlush(shipment);
        return response(shipment);
    }

    /** What each order line holds on each record, keyed by order line id and record id. */
    private static Map<String, BigDecimal> heldOn(Map<String, List<SalesOrderReservation>> byLine) {
        Map<String, BigDecimal> held = new HashMap<>();
        byLine.values().stream().flatMap(List::stream)
            .forEach(one -> held.merge(one.getOrderLineId() + "|" + one.getInventoryId(), one.held(), BigDecimal::add));
        return held;
    }

    private static java.time.OffsetDateTime createdAt(List<StockView> records, String inventoryId) {
        return records.stream().filter(one -> one.inventoryId().equals(inventoryId)).map(StockView::createdAt).findFirst().orElse(null);
    }

    private static boolean shippable(LotView lot, LocalDate today) {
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

    private SalesShipmentResponse response(SalesShipment shipment) {
        return response(shipment, orders.findById(shipment.getSalesOrderId()).orElse(null),
            shipmentLines.findAllByShipmentIdOrderByLineNo(shipment.getShipmentId()));
    }

    private static SalesShipmentResponse response(SalesShipment shipment, SalesOrder order, List<SalesShipmentLine> lines) {
        List<SalesShipmentResponse.Line> shown = lines.stream()
            .map(line -> new SalesShipmentResponse.Line(line.getLineId(), line.getLineNo(), line.getOrderLineId(), line.getItemId(),
                line.getItemCode(), line.getItemName(), line.getUnitCode(), line.getInventoryId(), line.getLotNo(), line.getLocation(),
                line.getQuantity(), line.getUnitPrice(), line.getQuantity().multiply(line.getUnitPrice()).setScale(SCALE, RoundingMode.HALF_UP),
                line.getCustomerItemCode(), line.getCustomerItemName()))
            .toList();
        BigDecimal total = shown.stream().map(SalesShipmentResponse.Line::lineValue).reduce(BigDecimal.ZERO.setScale(SCALE), BigDecimal::add);
        return new SalesShipmentResponse(shipment.getShipmentId(), shipment.getProjectId(), shipment.getShipmentNumber(), shipment.getStatus(),
            shipment.getSalesOrderId(), order == null ? null : order.getOrderNumber(), order == null ? null : order.getPartnerId(),
            order == null ? null : order.getPartnerName(), order == null ? null : order.getCustomerReference(), shipment.getShippedOn(),
            shipment.getNote(), total, shown, shipment.getCreatedBy(), shipment.getCreatedAt(), shipment.getCancelledBy(),
            shipment.getCancelledAt(), shipment.getCancelReason(), shipment.getCreditOverrideBy(), shipment.getCreditOverrideAt(),
            shipment.getCreditOverrideReason());
    }

    private static OffsetDateTime now() {
        return OffsetDateTime.now().truncatedTo(ChronoUnit.MICROS);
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
