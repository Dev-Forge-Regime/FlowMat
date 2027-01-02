package org.myweb.flowmat.domain.sales.application;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.domain.purchasing.application.publicapi.PurchaseDraftCommand;
import org.myweb.flowmat.domain.purchasing.application.publicapi.PurchasesForOrders;
import org.myweb.flowmat.domain.purchasing.application.publicapi.PurchasesForOrders.Supply;
import org.myweb.flowmat.domain.purchasing.application.publicapi.PurchasesForOrders.UsualSupplier;
import org.myweb.flowmat.domain.sales.api.dto.request.OrderPurchaseRequest;
import org.myweb.flowmat.domain.sales.api.dto.response.OrderPurchasesResponse;
import org.myweb.flowmat.domain.sales.api.dto.response.PlanSuggestionResponse;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrder;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderLine;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderPurchase;
import org.myweb.flowmat.domain.sales.repository.SalesOrderLineRepository;
import org.myweb.flowmat.domain.sales.repository.SalesOrderPurchaseRepository;
import org.myweb.flowmat.domain.sales.repository.SalesOrderRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.myweb.flowmat.global.util.InBatches;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Drafts purchase orders for what a confirmed order is short of (docs/architecture/adr/ADR-115-purchase-from-order.md). It only
 * drafts: ordering, receiving and cancelling stay with purchasing. One request at a time per order, under the order's row lock.
 */
@Service
@RequiredArgsConstructor
public class OrderPurchaseService {
    private static final int SCALE = 4;
    private static final int MAX_LINES = 100;
    private static final int MAX_REQUEST_ID = 100;

    private final SalesOrderRepository orders;
    private final SalesOrderLineRepository lines;
    private final SalesOrderPurchaseRepository links;
    private final PlanSuggestionService plans;
    private final PurchasesForOrders purchasing;
    private final ProjectCalendarQuery calendar;
    private final ProjectAccess access;
    private final IdGenerator ids;

    @Transactional(readOnly = true)
    public OrderPurchasesResponse get(String salesOrderId) {
        SalesOrder order = orders.findById(salesOrderId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectReadAccess(order.getProjectId());
        return response(order, links.findAllBySalesOrderId(order.getSalesOrderId()));
    }

    /** One draft a supplier; the whole request or nothing. The same request id with the same lines answers as the order is now. */
    @Transactional
    public OrderPurchasesResponse buy(String salesOrderId, OrderPurchaseRequest request) {
        SalesOrder order = orders.findForUpdate(salesOrderId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(order.getProjectId());
        if (request == null) {
            throw bad("Send what to buy.");
        }
        String requestId = required(request.requestId(), "requestId");
        if (requestId.length() > MAX_REQUEST_ID) {
            throw bad("requestId is at most " + MAX_REQUEST_ID + " characters.");
        }
        Map<String, OrderPurchaseRequest.Line> wanted = wanted(order, request.lines());
        List<SalesOrderPurchase> bought = links.findAllBySalesOrderId(order.getSalesOrderId());
        List<SalesOrderPurchase> earlier = bought.stream().filter(one -> one.getRequestId().equals(requestId)).toList();
        if (!earlier.isEmpty()) {
            if (earlier.size() == wanted.size() && earlier.stream().allMatch(one -> same(one, wanted.get(one.getItemId())))) {
                return response(order, bought);
            }
            throw new BusinessException(ErrorCode.CONFLICT, "requestId already belongs to a different purchase.");
        }
        if (!SalesOrder.CONFIRMED.equals(order.getStatus())) {
            throw new BusinessException(ErrorCode.CONFLICT, order.getOrderNumber() + " is " + order.getStatus()
                + "; only a confirmed order is bought for.");
        }
        if (request.seen() == null) {
            throw bad("seen is required.");
        }
        if (request.seen() != bought.size()) {
            throw new BusinessException(ErrorCode.CONFLICT, "Someone else has bought for " + order.getOrderNumber()
                + " in the meantime. Read it again before buying more.");
        }

        Map<String, List<OrderPurchaseRequest.Line>> bySupplier = wanted.values().stream()
            .collect(Collectors.groupingBy(line -> line.supplierId().trim(), LinkedHashMap::new, Collectors.toList()));
        List<SalesOrderLine> ordered = lines.findAllBySalesOrderIdOrderByLineNo(order.getSalesOrderId());
        String actor = access.requireCurrentUserId();
        OffsetDateTime now = OffsetDateTime.now();
        List<SalesOrderPurchase> made = new ArrayList<>();
        bySupplier.forEach((supplierId, its) -> {
            // The first day one of the items bought here is due (ADR-120).
            Set<String> bringing = its.stream().map(line -> line.itemId().trim()).collect(Collectors.toSet());
            String note = "For " + order.getOrderNumber() + ordered.stream().filter(line -> bringing.contains(line.getItemId()))
                .map(line -> line.dueOn(order)).filter(Objects::nonNull).min(Comparator.naturalOrder()).map(day -> ", due " + day).orElse("");
            String purchaseOrderId = purchasing.draft(order.getProjectId(), supplierId, note,
                its.stream().map(line -> new PurchaseDraftCommand.Line(line.itemId().trim(), line.quantity())).toList());
            for (OrderPurchaseRequest.Line line : its) {
                SalesOrderPurchase link = new SalesOrderPurchase();
                link.setLinkId(ids.generate());
                link.setProjectId(order.getProjectId());
                link.setSalesOrderId(order.getSalesOrderId());
                link.setRequestId(requestId);
                link.setPurchaseOrderId(purchaseOrderId);
                link.setSupplierId(supplierId);
                link.setItemId(line.itemId().trim());
                link.setQuantity(line.quantity());
                link.setCreatedBy(actor);
                link.setCreatedAt(now);
                made.add(link);
            }
        });
        links.saveAllAndFlush(made);
        bought = new ArrayList<>(bought);
        bought.addAll(made);
        return response(order, bought);
    }

    /** The lines by item, each an item of the order once; purchasing checks the supplier and the quantity. */
    private Map<String, OrderPurchaseRequest.Line> wanted(SalesOrder order, List<OrderPurchaseRequest.Line> typed) {
        if (typed == null || typed.isEmpty()) {
            throw bad("Choose at least one item to buy.");
        }
        if (typed.size() > MAX_LINES) {
            throw bad("Buy at most " + MAX_LINES + " items at once.");
        }
        Map<String, String> codes = lines.findAllBySalesOrderIdOrderByLineNo(order.getSalesOrderId()).stream()
            .collect(Collectors.toMap(SalesOrderLine::getItemId, SalesOrderLine::getItemCode, (one, other) -> one));
        Map<String, OrderPurchaseRequest.Line> byItem = new LinkedHashMap<>();
        for (int i = 0; i < typed.size(); i++) {
            OrderPurchaseRequest.Line line = typed.get(i);
            String code = line == null || line.itemId() == null ? null : codes.get(line.itemId().trim());
            if (code == null) {
                throw bad("Line " + (i + 1) + ": choose an item of " + order.getOrderNumber() + ".");
            }
            if (line.supplierId() == null || line.supplierId().isBlank()) {
                throw bad(code + ": choose the supplier.");
            }
            if (line.quantity() == null || line.quantity().signum() <= 0) {
                throw bad(code + ": the quantity is more than 0.");
            }
            if (byItem.put(line.itemId().trim(), line) != null) {
                throw bad(code + " is on two lines; combine them.");
            }
        }
        return byItem;
    }

    private static boolean same(SalesOrderPurchase one, OrderPurchaseRequest.Line line) {
        return line != null && one.getSupplierId().equals(line.supplierId().trim()) && one.getQuantity().compareTo(line.quantity()) == 0;
    }

    private OrderPurchasesResponse response(SalesOrder order, List<SalesOrderPurchase> bought) {
        Map<String, String> codes = lines.findAllBySalesOrderIdOrderByLineNo(order.getSalesOrderId()).stream()
            .collect(Collectors.toMap(SalesOrderLine::getItemId, SalesOrderLine::getItemCode, (one, other) -> one));
        Map<String, PurchasesForOrders.Purchase> purchases = purchasing.find(order.getProjectId(),
                bought.stream().map(SalesOrderPurchase::getPurchaseOrderId).distinct().toList()).stream()
            .collect(Collectors.toMap(PurchasesForOrders.Purchase::purchaseOrderId, Function.identity()));
        List<OrderPurchasesResponse.Purchase> shown = bought.stream().filter(one -> purchases.containsKey(one.getPurchaseOrderId())).map(one -> {
            PurchasesForOrders.Purchase purchase = purchases.get(one.getPurchaseOrderId());
            PurchasesForOrders.Purchase.Line line = purchase.lines().stream().filter(its -> its.itemId().equals(one.getItemId()))
                .findFirst().orElse(null);
            return new OrderPurchasesResponse.Purchase(purchase.purchaseOrderId(), purchase.orderNumber(), purchase.supplierName(),
                purchase.status(), one.getItemId(), codes.get(one.getItemId()), scaled(one.getQuantity()),
                line == null ? null : scaled(line.quantity()), line == null ? null : scaled(line.receivedQuantity()),
                line == null ? null : line.expectedDate());
        }).sorted(Comparator.comparing(OrderPurchasesResponse.Purchase::orderNumber, DocumentNumbers.ORDER)
            .thenComparing(OrderPurchasesResponse.Purchase::itemCode)).toList();
        return new OrderPurchasesResponse(order.getSalesOrderId(), order.getOrderNumber(), order.getStatus(), bought.size(),
            SalesOrder.CONFIRMED.equals(order.getStatus()) ? items(order) : List.of(), shown);
    }

    /**
     * What each item of the order needs and where it comes from. What was bought for an order and is still to come covers that
     * order first; what is then left of the project's purchases goes to its open lines in the order free stock does (ADR-065). No
     * two orders count the same one.
     */
    private List<OrderPurchasesResponse.Item> items(SalesOrder order) {
        Map<String, Supply> supply = purchasing.supply(order.getProjectId(), calendar.today(order.getProjectId()));
        Map<String, BigDecimal> left = new HashMap<>();
        supply.forEach((itemId, one) -> left.put(itemId, one.total()));
        List<PlanSuggestionResponse> open = plans.suggestions(order.getProjectId(), null);
        Map<Need, BigDecimal> own = boughtFor(order.getProjectId(), open);
        Map<String, BigDecimal> covered = new HashMap<>();
        for (PlanSuggestionResponse line : open) {
            BigDecimal take = take(own, new Need(line.salesOrderId(), line.itemId()), line.toPlan());
            left.computeIfPresent(line.itemId(), (itemId, all) -> all.subtract(take));
            covered.put(line.lineId(), take);
        }
        Map<String, Sum> byItem = new LinkedHashMap<>();
        for (PlanSuggestionResponse line : open) {
            BigDecimal its = covered.get(line.lineId());
            BigDecimal take = its.add(take(left, line.itemId(), line.toPlan().subtract(its)));
            if (line.salesOrderId().equals(order.getSalesOrderId())) {
                byItem.merge(line.itemId(), new Sum(line, line.fromStock(), take, line.toPlan().subtract(take)), Sum::plus);
            }
        }
        Map<String, UsualSupplier> usual = purchasing.usualSuppliers(order.getProjectId(), byItem.keySet());
        return byItem.values().stream().map(sum -> {
            UsualSupplier supplier = usual.get(sum.line.itemId());
            return new OrderPurchasesResponse.Item(sum.line.itemId(), sum.line.itemCode(), sum.line.itemName(), sum.line.unitCode(),
                scaled(sum.stock.add(sum.purchases).add(sum.toBuy)), scaled(sum.stock), scaled(sum.purchases), scaled(sum.toBuy),
                scaled(supply.getOrDefault(sum.line.itemId(), Supply.NONE).undated()), supplier == null ? null : supplier.supplierId(),
                supplier == null ? null : supplier.supplierName(), supplier == null ? null : supplier.unitPrice());
        }).toList();
    }

    /** What is still to come of the purchases made for each of these orders, by order and item. */
    private Map<Need, BigDecimal> boughtFor(String projectId, List<PlanSuggestionResponse> open) {
        List<SalesOrderPurchase> bought = InBatches.of(open.stream().map(PlanSuggestionResponse::salesOrderId).distinct().toList(),
            links::findAllBySalesOrderIdIn);
        Map<String, PurchasesForOrders.Purchase> purchases = purchasing.find(projectId,
                bought.stream().map(SalesOrderPurchase::getPurchaseOrderId).distinct().toList()).stream()
            .collect(Collectors.toMap(PurchasesForOrders.Purchase::purchaseOrderId, Function.identity()));
        Map<Need, BigDecimal> coming = new HashMap<>();
        for (SalesOrderPurchase one : bought) {
            PurchasesForOrders.Purchase purchase = purchases.get(one.getPurchaseOrderId());
            if (purchase != null) {
                purchase.lines().stream().filter(line -> line.itemId().equals(one.getItemId()))
                    .forEach(line -> coming.merge(new Need(one.getSalesOrderId(), one.getItemId()), line.left(), BigDecimal::add));
            }
        }
        return coming;
    }

    /** Takes up to the wanted quantity from what the key has, and says how much it took. */
    private static <K> BigDecimal take(Map<K, BigDecimal> from, K key, BigDecimal wanted) {
        BigDecimal there = from.getOrDefault(key, BigDecimal.ZERO);
        BigDecimal taken = there.min(wanted).max(BigDecimal.ZERO);
        from.put(key, there.subtract(taken));
        return taken;
    }

    private record Need(String salesOrderId, String itemId) {
    }

    private record Sum(PlanSuggestionResponse line, BigDecimal stock, BigDecimal purchases, BigDecimal toBuy) {
        Sum plus(Sum other) {
            return new Sum(line, stock.add(other.stock), purchases.add(other.purchases), toBuy.add(other.toBuy));
        }
    }

    private static BigDecimal scaled(BigDecimal value) {
        return value.setScale(SCALE, RoundingMode.HALF_UP);
    }

    private static String required(String value, String field) {
        if (value == null || value.isBlank()) {
            throw bad(field + " is required.");
        }
        return value.trim();
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
