package org.myweb.flowmat.domain.sales.application;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogItemView;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogQuery;
import org.myweb.flowmat.domain.catalog.application.publicapi.ItemStatusRule;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectDirectory;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesOrderActionRequest;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesOrderDatesRequest;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesOrderLineRequest;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesOrderRequest;
import org.myweb.flowmat.domain.sales.api.dto.response.CreditCheckResponse;
import org.myweb.flowmat.domain.sales.api.dto.response.SalesOrderLineResponse;
import org.myweb.flowmat.domain.sales.api.dto.response.SalesOrderOpenWorkOrder;
import org.myweb.flowmat.domain.sales.api.dto.response.SalesOrderReservationView;
import org.myweb.flowmat.domain.sales.api.dto.response.SalesOrderResponse;
import org.myweb.flowmat.domain.sales.api.dto.response.SalesOrderWorkOrder;
import org.myweb.flowmat.domain.sales.application.publicapi.OrderProduction.LineOutput;
import org.myweb.flowmat.domain.sales.application.publicapi.OrderProduction.LineWorkOrder;
import org.myweb.flowmat.domain.sales.domain.entity.CustomerItemCode;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrder;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderDateChange;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderLine;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderReservation;
import org.myweb.flowmat.domain.sales.repository.SalesOrderLineRepository;
import org.myweb.flowmat.domain.sales.repository.SalesOrderRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.outbox.OutboxWriter;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Quotes and sales orders (docs/architecture/adr/ADR-053-sales-orders.md). A quote is changed whole; confirmed, it becomes an
 * order under the same number and its lines stay; either is cancelled with a reason. The customer is an active customer of the
 * project, kept by id with the name it had; the lines keep the item's code, name and unit as they were.
 */
@Service
@RequiredArgsConstructor
public class SalesOrderService {
    private static final String KEY = "sales-order|";
    private static final int MAX_REFERENCE = 50;
    private static final int MAX_NOTE = 500;
    private static final int MAX_LINES = 200;
    private static final int MAX_INTEGER_DIGITS = 10;
    private static final int SCALE = 4;

    private final SalesOrderRepository orders;
    private final SalesOrderLineRepository lines;
    private final OutboxWriter outbox;
    private final ProjectDirectory directory;
    private final ShippedQuantities shipped;
    private final SalesReservations reservations;
    private final CreditLimits credit;
    private final MadeForOrders madeForOrders;
    private final PartnerQuery partners;
    private final ListedPrices listedPrices;
    private final CustomerCodes customerCodes;
    private final DueDateHistory dueDates;
    private final CatalogQuery catalog;
    private final ProjectAccess access;
    private final IdGenerator ids;

    /** Newest number first; a status keeps only orders in it. */
    @Transactional(readOnly = true)
    public List<SalesOrderResponse> list(String projectId, String status) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        String wanted = status == null || status.isBlank() ? null : status(status);
        List<SalesOrder> found = orders.findAllByProjectId(project).stream()
            .filter(order -> wanted == null || wanted.equals(order.getStatus()))
            .sorted(Comparator.comparing(SalesOrder::getOrderNumber, DocumentNumbers.ORDER).reversed())
            .toList();
        return responses(project, found);
    }

    /** The project's orders given, in their order, with their lines and what was shipped, made and held for them. */
    List<SalesOrderResponse> responses(String project, List<SalesOrder> found) {
        Map<String, List<SalesOrderLine>> byOrder = found.isEmpty() ? Map.of()
            : lines.findAllBySalesOrderIdIn(found.stream().map(SalesOrder::getSalesOrderId).toList()).stream()
                .collect(Collectors.groupingBy(SalesOrderLine::getSalesOrderId));
        Map<String, BigDecimal> sent = shipped.byOrderLine(found.stream().map(SalesOrder::getSalesOrderId).toList());
        Map<String, List<SalesOrderWorkOrder>> made = madeFor(project, byOrder.values().stream().flatMap(List::stream).toList());
        Map<String, List<SalesOrderReservation>> held = reservations.holding(found.stream().map(SalesOrder::getSalesOrderId).toList());
        Map<String, List<SalesOrderDateChange>> moved = dueDates.of(found.stream().map(SalesOrder::getSalesOrderId).toList());
        return found.stream()
            .map(order -> response(order, byOrder.getOrDefault(order.getSalesOrderId(), List.of()).stream()
                .sorted(Comparator.comparingInt(SalesOrderLine::getLineNo)).toList(), sent, made, held,
                moved.getOrDefault(order.getSalesOrderId(), List.of())))
            .toList();
    }

    @Transactional(readOnly = true)
    public SalesOrderResponse get(String salesOrderId) {
        SalesOrder order = orders.findById(salesOrderId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectReadAccess(order.getProjectId());
        return response(order);
    }

    /** A new quote, numbered SO-0001 onwards in the project (ADR-053 decision 1). */
    @Transactional
    public SalesOrderResponse create(SalesOrderRequest request) {
        if (request == null) {
            throw bad("Send the quote.");
        }
        String projectId = required(request.projectId(), "projectId");
        access.requireProjectWriteAccess(projectId);
        SalesOrder order = new SalesOrder();
        order.setSalesOrderId(ids.generate());
        order.setProjectId(projectId);
        order.setStatus(SalesOrder.QUOTE);
        List<SalesOrderLine> typed = fill(order, request);
        order.setVersion(0);
        order.setCreatedBy(access.requireCurrentUserId());
        order.setCreatedAt(now());
        orders.lockKey(KEY + projectId);
        order.setOrderNumber(String.format(Locale.ROOT, "SO-%04d", orders.countByProjectId(projectId) + 1));
        orders.saveAndFlush(order);
        lines.saveAllAndFlush(typed);
        return response(order, typed, Map.of(), Map.of(), Map.of(), List.of());
    }

    /** Changes a quote whole, from the version the editor loaded; a confirmed or cancelled order is refused (ADR-053 decision 4). */
    @Transactional
    public SalesOrderResponse update(String salesOrderId, SalesOrderRequest request) {
        SalesOrder order = lock(salesOrderId);
        access.requireProjectWriteAccess(order.getProjectId());
        if (request == null) {
            throw bad("Send the quote.");
        }
        requireVersion(order, request.expectedVersion());
        if (!SalesOrder.QUOTE.equals(order.getStatus())) {
            throw new BusinessException(ErrorCode.CONFLICT, order.getOrderNumber() + " is " + order.getStatus()
                + "; only a quote changes.");
        }
        List<SalesOrderLine> typed = fill(order, request);
        lines.deleteAllOfOrder(order.getSalesOrderId());
        touch(order);
        orders.saveAndFlush(order);
        lines.saveAllAndFlush(typed);
        return response(order, typed, Map.of(), Map.of(), Map.of(), List.of());
    }

    /**
     * A quote becomes a confirmed order; its customer and items must still be active. Confirming an order that already is answers
     * it as it is, so a repeat after a lost answer is harmless.
     */
    @Transactional
    public SalesOrderResponse confirm(String salesOrderId, SalesOrderActionRequest request) {
        SalesOrder order = lock(salesOrderId);
        access.requireProjectWriteAccess(order.getProjectId());
        if (SalesOrder.CONFIRMED.equals(order.getStatus())) {
            return response(order);
        }
        if (SalesOrder.CANCELLED.equals(order.getStatus())) {
            throw new BusinessException(ErrorCode.CONFLICT, order.getOrderNumber() + " is cancelled.");
        }
        requireVersion(order, request == null ? null : request.expectedVersion());
        List<SalesOrderLine> current = lines.findAllBySalesOrderIdOrderByLineNo(order.getSalesOrderId());
        customer(order.getProjectId(), order.getPartnerId());
        Map<String, CatalogItemView> items = catalog.findItems(current.stream().map(SalesOrderLine::getItemId).distinct().toList());
        for (SalesOrderLine line : current) {
            item(order.getProjectId(), line.getItemId(), items);
        }
        String actor = access.requireCurrentUserId();
        // One customer's confirms go one at a time, so two quotes cannot each pass the limit the pair goes over (ADR-071 decision 4).
        orders.lockKey(CreditLimits.KEY + order.getProjectId() + "|" + order.getPartnerId());
        CreditCheckResponse check = credit.check(order, current);
        if (check.over()) {
            String reason = request != null && Boolean.TRUE.equals(request.overCreditLimit()) ? text(request.reason(), "reason", MAX_NOTE) : null;
            if (reason == null) {
                throw new BusinessException(ErrorCode.CONFLICT, order.getOrderNumber() + " would take " + order.getPartnerName()
                    + " to " + won(check.total()) + ", over its credit limit of " + won(check.creditLimit())
                    + "; confirm it over the limit with a reason, or wait for payment.");
            }
            order.setCreditOverrideBy(actor);
            order.setCreditOverrideAt(now());
            order.setCreditOverrideReason(reason);
        }
        order.setStatus(SalesOrder.CONFIRMED);
        order.setConfirmedBy(actor);
        order.setConfirmedAt(now());
        touch(order);
        orders.saveAndFlush(order);
        confirmedEvent(order, current);
        return response(order, current, Map.of(), Map.of(), Map.of(), List.of());
    }

    /** erp.sales.order.confirmed v1 (docs/architecture/adr/ADR-080-outbox-events.md decision 6), with the confirm. */
    private void confirmedEvent(SalesOrder order, List<SalesOrderLine> current) {
        Map<String, Object> payload = new java.util.LinkedHashMap<>();
        payload.put("salesOrderId", order.getSalesOrderId());
        payload.put("orderNumber", order.getOrderNumber());
        payload.put("partnerId", order.getPartnerId());
        payload.put("partnerName", order.getPartnerName());
        payload.put("dueDate", order.getDueDate() == null ? null : order.getDueDate().toString());
        payload.put("confirmedBy", order.getConfirmedBy());
        payload.put("lines", current.stream().map(line -> {
            Map<String, Object> one = new java.util.LinkedHashMap<>();
            one.put("lineId", line.getLineId());
            one.put("lineNo", line.getLineNo());
            one.put("itemId", line.getItemId());
            one.put("itemCode", line.getItemCode());
            one.put("itemName", line.getItemName());
            one.put("quantity", line.getQuantity());
            one.put("unitCode", line.getUnitCode());
            one.put("dueDate", line.dueOn(order) == null ? null : line.dueOn(order).toString());
            return one;
        }).toList());
        outbox.append(SalesEvents.ORDER_CONFIRMED, 1, "sales", directory.organizationOf(order.getProjectId()).orElse(null),
            order.getProjectId(), order.getSalesOrderId(), order.getVersion(), null, payload);
    }

    /**
     * Where confirming this quote would take its customer against the credit limit (ADR-071 decision 3); read only, so the screen
     * can ask for a reason before it confirms. A confirmed order answers what it counts now, with itself as this order.
     */
    @Transactional(readOnly = true)
    public CreditCheckResponse creditCheck(String salesOrderId) {
        SalesOrder order = orders.findById(salesOrderId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectReadAccess(order.getProjectId());
        if (SalesOrder.CONFIRMED.equals(order.getStatus())) {
            return credit.standing(order);
        }
        return credit.check(order, lines.findAllBySalesOrderIdOrderByLineNo(order.getSalesOrderId()));
    }

    /**
     * Cancels a quote or an order, saying why; the stock its lines still hold is released (ADR-066 decision 6), and
     * the work orders chosen with it are cancelled in the same transaction (ADR-055 decision 7). Cancelling one that already is
     * answers it as it is.
     */
    @Transactional
    public SalesOrderResponse cancel(String salesOrderId, SalesOrderActionRequest request) {
        SalesOrder order = lock(salesOrderId);
        access.requireProjectWriteAccess(order.getProjectId());
        if (SalesOrder.CANCELLED.equals(order.getStatus())) {
            return answeredBefore(order, request);
        }
        requireVersion(order, request == null ? null : request.expectedVersion());
        if (shipped.anyShipped(order.getSalesOrderId())) {
            throw new BusinessException(ErrorCode.CONFLICT, order.getOrderNumber() + " has shipments; cancel them first.");
        }
        String reason = text(request.reason(), "reason", MAX_NOTE);
        if (reason == null) {
            throw bad("Say why the order is cancelled.");
        }
        String actor = access.requireCurrentUserId();
        cancelWorkOrders(order, request);
        reservations.releaseAll(order.getSalesOrderId(), order.getOrderNumber() + " cancelled: " + reason, actor);
        order.setStatus(SalesOrder.CANCELLED);
        order.setCancelledBy(actor);
        order.setCancelledAt(now());
        order.setCancelReason(reason);
        touch(order);
        orders.saveAndFlush(order);
        return response(order);
    }

    /**
     * Closes a confirmed order that will not ship in full, saying why (ADR-067): the rest is given up, so it no longer ships, plans
     * or holds stock; what it holds is released, and the work orders chosen with it are cancelled (ADR-055 decision 7). Its shipments
     * stay. Closing one that already is answers it as it is.
     */
    @Transactional
    public SalesOrderResponse close(String salesOrderId, SalesOrderActionRequest request) {
        SalesOrder order = lock(salesOrderId);
        access.requireProjectWriteAccess(order.getProjectId());
        if (SalesOrder.CLOSED.equals(order.getStatus())) {
            return answeredBefore(order, request);
        }
        if (!SalesOrder.CONFIRMED.equals(order.getStatus())) {
            throw new BusinessException(ErrorCode.CONFLICT, order.getOrderNumber() + " is " + order.getStatus()
                + "; only a confirmed order closes.");
        }
        requireVersion(order, request == null ? null : request.expectedVersion());
        String reason = text(request.reason(), "reason", MAX_NOTE);
        if (reason == null) {
            throw bad("Say why the order is closed.");
        }
        String actor = access.requireCurrentUserId();
        cancelWorkOrders(order, request);
        reservations.releaseAll(order.getSalesOrderId(), order.getOrderNumber() + " closed: " + reason, actor);
        order.setStatus(SalesOrder.CLOSED);
        order.setClosedBy(actor);
        order.setClosedAt(now());
        order.setCloseReason(reason);
        touch(order);
        orders.saveAndFlush(order);
        return response(order);
    }

    /** Makes a closed order confirmed again, so the rest of it can ship (ADR-067 decision 4). Reopening a confirmed one answers it. */
    @Transactional
    public SalesOrderResponse reopen(String salesOrderId, SalesOrderActionRequest request) {
        SalesOrder order = lock(salesOrderId);
        access.requireProjectWriteAccess(order.getProjectId());
        if (SalesOrder.CONFIRMED.equals(order.getStatus())) {
            return response(order);
        }
        if (!SalesOrder.CLOSED.equals(order.getStatus())) {
            throw new BusinessException(ErrorCode.CONFLICT, order.getOrderNumber() + " is " + order.getStatus()
                + "; only a closed order reopens.");
        }
        requireVersion(order, request == null ? null : request.expectedVersion());
        order.setStatus(SalesOrder.CONFIRMED);
        order.setClosedBy(null);
        order.setClosedAt(null);
        order.setCloseReason(null);
        touch(order);
        orders.saveAndFlush(order);
        return response(order);
    }

    /**
     * Moves the due dates of a confirmed order, saying why (ADR-120 decision 3); who moved what from which day to which is kept. A
     * line that has shipped in full keeps its date. Sending the dates it already has changes nothing, so a repeat after a lost answer
     * is harmless.
     */
    @Transactional
    public SalesOrderResponse changeDueDates(String salesOrderId, SalesOrderDatesRequest request) {
        SalesOrder order = lock(salesOrderId);
        access.requireProjectWriteAccess(order.getProjectId());
        if (request == null) {
            throw bad("Send the due dates.");
        }
        if (!SalesOrder.CONFIRMED.equals(order.getStatus())) {
            throw new BusinessException(ErrorCode.CONFLICT, order.getOrderNumber() + " is " + order.getStatus()
                + "; only the due dates of a confirmed order move.");
        }
        String reason = text(request.reason(), "reason", MAX_NOTE);
        if (reason == null) {
            throw bad("Say why the due dates move.");
        }
        Map<String, SalesOrderLine> byId = lines.findAllBySalesOrderIdOrderByLineNo(order.getSalesOrderId()).stream()
            .collect(Collectors.toMap(SalesOrderLine::getLineId, Function.identity()));
        Map<String, BigDecimal> sent = shipped.byOrderLine(List.of(order.getSalesOrderId()));
        String actor = access.requireCurrentUserId();
        OffsetDateTime now = now();
        List<SalesOrderDateChange> changes = new ArrayList<>();
        if (!Objects.equals(request.dueDate(), order.getDueDate())) {
            if (request.dueDate() != null && request.dueDate().isBefore(order.getOrderDate())) {
                throw bad("dueDate cannot be before orderDate.");
            }
            changes.add(dateChange(order, null, order.getDueDate(), request.dueDate(), reason, actor, now));
            order.setDueDate(request.dueDate());
        }
        Set<String> seen = new HashSet<>();
        for (SalesOrderDatesRequest.Line wanted : request.lines() == null ? List.<SalesOrderDatesRequest.Line>of() : request.lines()) {
            SalesOrderLine line = wanted == null || wanted.lineId() == null ? null : byId.get(wanted.lineId());
            if (line == null) {
                throw bad("A line to move is not on " + order.getOrderNumber() + ".");
            }
            if (!seen.add(line.getLineId())) {
                throw bad("Line " + line.getLineNo() + " appears twice; send each line once.");
            }
            if (Objects.equals(wanted.dueDate(), line.getDueDate())) {
                continue;
            }
            if (wanted.dueDate() != null && wanted.dueDate().isBefore(order.getOrderDate())) {
                throw bad("Line " + line.getLineNo() + ": dueDate cannot be before orderDate.");
            }
            if (sent.getOrDefault(line.getLineId(), BigDecimal.ZERO).compareTo(line.getQuantity()) >= 0) {
                throw new BusinessException(ErrorCode.CONFLICT, "Line " + line.getLineNo() + " has shipped in full; its due date stays.");
            }
            changes.add(dateChange(order, line.getLineId(), line.getDueDate(), wanted.dueDate(), reason, actor, now));
            line.setDueDate(wanted.dueDate());
        }
        if (!changes.isEmpty()) {
            requireVersion(order, request.expectedVersion());
            touch(order);
            orders.saveAndFlush(order);
            lines.saveAllAndFlush(byId.values());
            dueDates.add(changes);
        }
        return response(order);
    }

    private SalesOrderDateChange dateChange(SalesOrder order, String lineId, LocalDate previous, LocalDate due, String reason, String actor,
                                            OffsetDateTime at) {
        SalesOrderDateChange change = new SalesOrderDateChange();
        change.setChangeId(ids.generate());
        change.setProjectId(order.getProjectId());
        change.setSalesOrderId(order.getSalesOrderId());
        change.setLineId(lineId);
        change.setPreviousDate(previous);
        change.setDueDate(due);
        change.setReason(reason);
        change.setChangedBy(actor);
        change.setChangedAt(at);
        return change;
    }

    /**
     * The open work orders made for the order's lines, with what each has made and whether the reader can choose it when the
     * order is cancelled or closed (ADR-055 decision 7). Production says which it cancels; its cancel is the project owner's.
     */
    @Transactional(readOnly = true)
    public List<SalesOrderOpenWorkOrder> openWorkOrders(String salesOrderId) {
        SalesOrder order = orders.findById(salesOrderId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectReadAccess(order.getProjectId());
        List<SalesOrderLine> current = lines.findAllBySalesOrderIdOrderByLineNo(salesOrderId);
        Map<String, List<LineWorkOrder>> found = madeForOrders.findByOrderLines(order.getProjectId(),
            current.stream().map(SalesOrderLine::getLineId).toList());
        List<String> open = found.values().stream().flatMap(List::stream)
            .filter(view -> PlanSuggestionService.OPEN_WORK_ORDERS.contains(view.workOrderStatus())).map(LineWorkOrder::workOrderId).toList();
        Map<String, LineOutput> made = madeForOrders.findOutputs(order.getProjectId(), open);
        boolean owner = "owner".equalsIgnoreCase(access.resolveCurrentUserRole(order.getProjectId()));
        return current.stream().flatMap(line -> found.getOrDefault(line.getLineId(), List.of()).stream()
            .filter(view -> open.contains(view.workOrderId()))
            .map(view -> new SalesOrderOpenWorkOrder(line.getLineNo(), view.workOrderId(), view.workOrderNumber(), view.workOrderStatus(),
                line.getItemCode(), line.getItemName(), line.getUnitCode(), view.targetQuantity(),
                made.containsKey(view.workOrderId()) ? made.get(view.workOrderId()).producedQuantity() : BigDecimal.ZERO,
                !view.cancellable() ? "started" : owner ? null : "owner_only")))
            .toList();
    }

    /** Before the order gives back its stock, so work orders are locked ahead of stock, as production locks them. */
    private void cancelWorkOrders(SalesOrder order, SalesOrderActionRequest request) {
        List<String> chosen = chosenWorkOrders(request);
        if (!chosen.isEmpty()) {
            madeForOrders.cancelForOrderLines(order.getProjectId(),
                lines.findAllBySalesOrderIdOrderByLineNo(order.getSalesOrderId()).stream().map(SalesOrderLine::getLineId).toList(), chosen);
        }
    }

    /**
     * The answer to a cancel or a close of an order that already is. A repeat after a lost answer finds its work orders cancelled
     * too; when someone else ended the order first and left them open, it says so instead of passing them over.
     */
    private SalesOrderResponse answeredBefore(SalesOrder order, SalesOrderActionRequest request) {
        SalesOrderResponse answer = response(order);
        List<String> chosen = chosenWorkOrders(request);
        List<String> cancelled = answer.lines().stream().flatMap(line -> line.workOrders().stream())
            .filter(one -> "cancelled".equals(one.status())).map(SalesOrderWorkOrder::workOrderId).toList();
        if (!cancelled.containsAll(chosen)) {
            throw new BusinessException(ErrorCode.CONFLICT, order.getOrderNumber() + " is already " + order.getStatus()
                + ", and the chosen work orders were not cancelled with it; cancel them from the work orders.");
        }
        return answer;
    }

    private static List<String> chosenWorkOrders(SalesOrderActionRequest request) {
        List<String> chosen = request == null || request.cancelWorkOrderIds() == null ? List.of() : request.cancelWorkOrderIds();
        if (chosen.stream().anyMatch(id -> id == null || id.isBlank())) {
            throw bad("cancelWorkOrderIds has an empty id.");
        }
        return chosen;
    }

    private List<SalesOrderLine> fill(SalesOrder order, SalesOrderRequest request) {
        PartnerView customer = customer(order.getProjectId(), required(request.partnerId(), "partnerId"));
        if (request.orderDate() == null) {
            throw bad("orderDate is required.");
        }
        if (request.dueDate() != null && request.dueDate().isBefore(request.orderDate())) {
            throw bad("dueDate cannot be before orderDate.");
        }
        List<SalesOrderLineRequest> typed = request.lines() == null ? List.of() : request.lines();
        if (typed.isEmpty()) {
            throw bad("Add at least one line.");
        }
        if (typed.size() > MAX_LINES) {
            throw bad("A sales order has at most " + MAX_LINES + " lines.");
        }
        List<String> itemIds = new ArrayList<>();
        for (SalesOrderLineRequest line : typed) {
            if (line == null) {
                throw bad("A line is empty.");
            }
            itemIds.add(required(line.itemId(), "itemId"));
        }
        Map<String, CatalogItemView> items = catalog.findItems(itemIds.stream().distinct().toList());
        // A line sent without a price takes the customer's, for the order date and its quantity (ADR-109 decision 4).
        ListedPrices.Lookup listed = typed.stream().anyMatch(line -> line.unitPrice() == null)
            ? listedPrices.of(order.getProjectId(), customer.partnerId(), itemIds.stream().distinct().toList()) : null;
        Map<String, CustomerItemCode> codes = customerCodes.of(order.getProjectId(), customer.partnerId(), itemIds.stream().distinct().toList());
        List<SalesOrderLine> built = new ArrayList<>();
        for (int i = 0; i < typed.size(); i++) {
            SalesOrderLineRequest line = typed.get(i);
            CatalogItemView item = item(order.getProjectId(), line.itemId().trim(), items);
            SalesOrderLine saved = new SalesOrderLine();
            saved.setLineId(ids.generate());
            saved.setSalesOrderId(order.getSalesOrderId());
            saved.setLineNo(i + 1);
            saved.setItemId(item.itemId());
            saved.setItemCode(item.itemCode());
            saved.setItemName(item.itemName());
            CustomerItemCode code = codes.get(item.itemId());
            saved.setCustomerItemCode(code == null ? null : code.getCustomerItemCode());
            saved.setCustomerItemName(code == null ? null : code.getCustomerItemName());
            saved.setUnitCode(item.unitCode());
            saved.setQuantity(amount(line.quantity(), "quantity", false, i + 1));
            saved.setUnitPrice(amount(line.unitPrice() != null ? line.unitPrice()
                : listed.price(item.itemId(), request.orderDate(), saved.getQuantity()).orElse(null), "unitPrice", true, i + 1));
            saved.setNote(text(line.note(), "note", MAX_NOTE));
            if (line.dueDate() != null && line.dueDate().isBefore(request.orderDate())) {
                throw bad("Line " + (i + 1) + ": dueDate cannot be before orderDate.");
            }
            saved.setDueDate(line.dueDate());
            built.add(saved);
        }
        order.setPartnerId(customer.partnerId());
        order.setPartnerName(customer.partnerName());
        order.setCustomerReference(text(request.customerReference(), "customerReference", MAX_REFERENCE));
        order.setOrderDate(request.orderDate());
        order.setDueDate(request.dueDate());
        order.setNote(text(request.note(), "note", MAX_NOTE));
        return built;
    }

    /** An active customer of the project: refused (400) when it is not a customer of it, (409) when it is switched off. */
    private PartnerView customer(String projectId, String partnerId) {
        PartnerView partner = partners.find(projectId, partnerId).filter(PartnerView::customer)
            .orElseThrow(() -> bad("Choose a customer of this project."));
        if (!partner.active()) {
            throw new BusinessException(ErrorCode.CONFLICT, partner.partnerName() + " is switched off.");
        }
        return partner;
    }

    private static CatalogItemView item(String projectId, String itemId, Map<String, CatalogItemView> items) {
        CatalogItemView item = items.get(itemId);
        if (item == null || !projectId.equals(item.projectId())) {
            throw bad("Choose an item of this project.");
        }
        if (!ItemStatusRule.isActive(item.itemStatus())) {
            throw new BusinessException(ErrorCode.CONFLICT, ItemStatusRule.refusal(item.itemCode(), item.itemStatus(), "sell it"));
        }
        return item;
    }

    /** More than 0 (or 0 and more when it may be free), at most four decimals and ten whole digits. */
    private static BigDecimal amount(BigDecimal value, String field, boolean zeroAllowed, int lineNo) {
        String where = "Line " + lineNo + ": " + field;
        if (value == null) {
            throw bad(where + " is required.");
        }
        if (zeroAllowed ? value.signum() < 0 : value.signum() <= 0) {
            throw bad(where + (zeroAllowed ? " cannot be below 0." : " must be more than 0."));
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

    private SalesOrder lock(String salesOrderId) {
        return orders.findForUpdate(salesOrderId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    }

    private static void requireVersion(SalesOrder order, Long expected) {
        if (expected == null) {
            throw bad("expectedVersion is required.");
        }
        if (order.getVersion() != expected) {
            throw new BusinessException(ErrorCode.CONFLICT, order.getOrderNumber() + " changed since it was opened; reload it and try again.");
        }
    }

    private void touch(SalesOrder order) {
        order.setVersion(order.getVersion() + 1);
        order.setUpdatedBy(access.requireCurrentUserId());
        order.setUpdatedAt(now());
    }

    private SalesOrderResponse response(SalesOrder order) {
        List<SalesOrderLine> current = lines.findAllBySalesOrderIdOrderByLineNo(order.getSalesOrderId());
        return response(order, current, shipped.byOrderLine(List.of(order.getSalesOrderId())), madeFor(order.getProjectId(), current),
            reservations.holding(List.of(order.getSalesOrderId())),
            dueDates.of(List.of(order.getSalesOrderId())).getOrDefault(order.getSalesOrderId(), List.of()));
    }

    /** The work orders made for these lines, by line id (ADR-055 decision 4). */
    private Map<String, List<SalesOrderWorkOrder>> madeFor(String projectId, List<SalesOrderLine> orderLines) {
        if (orderLines.isEmpty()) {
            return Map.of();
        }
        Map<String, List<LineWorkOrder>> found = madeForOrders.findByOrderLines(projectId,
            orderLines.stream().map(SalesOrderLine::getLineId).toList());
        return found.entrySet().stream().collect(Collectors.toMap(Map.Entry::getKey, entry -> entry.getValue().stream()
            .map(view -> new SalesOrderWorkOrder(view.workOrderId(), view.workOrderNumber(), view.workOrderStatus(), view.targetQuantity()))
            .toList()));
    }

    private static SalesOrderResponse response(SalesOrder order, List<SalesOrderLine> lines, Map<String, BigDecimal> sent,
                                               Map<String, List<SalesOrderWorkOrder>> made,
                                               Map<String, List<SalesOrderReservation>> held, List<SalesOrderDateChange> moved) {
        List<SalesOrderLineResponse> shown = lines.stream()
            .map(line -> {
                List<SalesOrderReservationView> holding = held.getOrDefault(line.getLineId(), List.of()).stream()
                    .map(one -> new SalesOrderReservationView(one.getReservationId(), one.getInventoryId(), one.getLotId(),
                        one.getLotNo(), one.getLocation(), one.held().setScale(SCALE, RoundingMode.HALF_UP)))
                    .toList();
                return new SalesOrderLineResponse(line.getLineId(), line.getLineNo(), line.getItemId(), line.getItemCode(),
                    line.getItemName(), line.getUnitCode(), line.getQuantity(), line.getUnitPrice(), value(line), line.getNote(),
                    sent.getOrDefault(line.getLineId(), BigDecimal.ZERO.setScale(SCALE)), made.getOrDefault(line.getLineId(), List.of()),
                    holding.stream().map(SalesOrderReservationView::heldQuantity).reduce(BigDecimal.ZERO.setScale(SCALE), BigDecimal::add),
                    holding, line.getCustomerItemCode(), line.getCustomerItemName(),
                    line.getDueDate());
            })
            .toList();
        boolean any = shown.stream().anyMatch(line -> line.shippedQuantity().signum() > 0);
        boolean all = !shown.isEmpty() && shown.stream().allMatch(line -> line.shippedQuantity().compareTo(line.quantity()) >= 0);
        String shipping = all ? "full" : any ? "partial" : "none";
        BigDecimal total = shown.stream().map(SalesOrderLineResponse::lineValue).reduce(BigDecimal.ZERO.setScale(SCALE), BigDecimal::add);
        return new SalesOrderResponse(order.getSalesOrderId(), order.getProjectId(), order.getOrderNumber(), order.getStatus(),
            order.getPartnerId(), order.getPartnerName(), order.getCustomerReference(), order.getOrderDate(), order.getDueDate(),
            order.getNote(), total, shown, order.getVersion(), order.getCreatedBy(), order.getCreatedAt(), order.getUpdatedBy(),
            order.getUpdatedAt(), order.getConfirmedBy(), order.getConfirmedAt(), order.getCancelledBy(), order.getCancelledAt(),
            order.getCancelReason(), shipping, order.getClosedBy(), order.getClosedAt(), order.getCloseReason(),
            order.getCreditOverrideBy(), order.getCreditOverrideAt(), order.getCreditOverrideReason(), DueDateHistory.shown(moved, lines));
    }

    /** The quantity times the unit price, to four decimals, as order values are kept (ADR-053 decision 3). */
    static BigDecimal value(SalesOrderLine line) {
        return line.getQuantity().multiply(line.getUnitPrice()).setScale(SCALE, RoundingMode.HALF_UP);
    }

    static String status(String typed) {
        String status = typed.trim().toLowerCase(Locale.ROOT);
        if (!List.of(SalesOrder.QUOTE, SalesOrder.CONFIRMED, SalesOrder.CLOSED, SalesOrder.CANCELLED).contains(status)) {
            throw bad("status is quote, confirmed, closed or cancelled.");
        }
        return status;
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

    /** Whole won as 1,234,000 won, for a message. */
    private static String won(BigDecimal amount) {
        return String.format(Locale.ROOT, "%,d won", amount.setScale(0, RoundingMode.HALF_UP).toBigIntegerExact());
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
