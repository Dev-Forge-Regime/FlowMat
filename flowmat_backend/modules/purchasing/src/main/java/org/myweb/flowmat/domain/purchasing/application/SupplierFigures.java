package org.myweb.flowmat.domain.purchasing.application;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.myweb.flowmat.domain.purchasing.api.dto.response.SupplierPurchaseSummaryResponse.Credit;
import org.myweb.flowmat.domain.purchasing.api.dto.response.SupplierPurchaseSummaryResponse.Delivery;
import org.myweb.flowmat.domain.purchasing.api.dto.response.SupplierPurchaseSummaryResponse.Spend;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrder;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrderDateChange;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrderLine;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseReceipt;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseReturn;

/**
 * The sums over a project's purchase orders by supplier (docs/domain/purchasing.md PO24, PO41, PO44, PO47, PO48). Orders come
 * newest first; a supplier goes by the name on the first of them, matched ignoring case.
 */
final class SupplierFigures {

    /** Bought on: ordered, received or closed. Drafts and cancelled orders were not. */
    static final Set<String> PLACED = Set.of(PurchaseOrderService.ORDERED, PurchaseOrderService.RECEIVED, PurchaseOrderService.CLOSED);

    private final List<PurchaseOrder> orders;
    private final Map<String, List<PurchaseOrderLine>> linesOf;
    private final Map<String, List<PurchaseReceipt>> receiptsOf;
    private final Map<String, List<PurchaseOrderDateChange>> movesOf;
    private final Map<String, List<PurchaseReturn>> returnsOf;
    private final Set<String> credited;
    private final ZoneId zone;

    /** @param credited the returns whose credit is kept */
    SupplierFigures(List<PurchaseOrder> orders, List<PurchaseOrderLine> lines, List<PurchaseReceipt> receipts,
                    List<PurchaseOrderDateChange> changes, List<PurchaseReturn> returns, Set<String> credited, ZoneId zone) {
        this.orders = orders;
        this.linesOf = by(lines, PurchaseOrderLine::getPurchaseOrderId);
        this.receiptsOf = by(receipts, PurchaseReceipt::getPurchaseOrderId);
        this.movesOf = by(changes.stream().filter(change -> change.getLineId() == null)
            .sorted(Comparator.comparing(PurchaseOrderDateChange::getChangedAt).thenComparing(PurchaseOrderDateChange::getChangeId)).toList(),
            PurchaseOrderDateChange::getPurchaseOrderId);
        this.returnsOf = by(returns, PurchaseReturn::getPurchaseOrderId);
        this.credited = credited;
        this.zone = zone;
    }

    /**
     * Fully received orders with an expected date, by the project day of their last receipt: on time against the date before any
     * change and the one it has now, each line against its own date or the order's. With {@code since}, only those that came in
     * on or after it; late now is always today's.
     */
    List<Delivery> delivery(LocalDate today, LocalDate since) {
        Map<String, DeliverySum> sums = new LinkedHashMap<>();
        for (PurchaseOrder order : orders) {
            LocalDate last = order.getExpectedDate();
            if (last == null) {
                continue;
            }
            if (PurchaseOrderService.ORDERED.equals(order.getStatus()) && last.isBefore(today)) {
                of(sums, order, DeliverySum::new).lateNow++;
            }
            List<PurchaseReceipt> came = receiptsOf.getOrDefault(order.getPurchaseOrderId(), List.of());
            if (!PurchaseOrderService.RECEIVED.equals(order.getStatus()) || came.isEmpty()) {
                continue;
            }
            LocalDate arrived = lastDay(came);
            if (since != null && arrived.isBefore(since)) {
                continue;
            }
            DeliverySum sum = of(sums, order, DeliverySum::new);
            sum.received++;
            if (!arrived.isAfter(firstDate(order))) {
                sum.onTimeFirst++;
            }
            if (!arrived.isAfter(last)) {
                sum.onTimeLast++;
            } else {
                sum.lateArrivals++;
                sum.daysLate += ChronoUnit.DAYS.between(last, arrived);
            }
            Map<String, List<PurchaseReceipt>> byLine = by(came, PurchaseReceipt::getLineId);
            for (PurchaseOrderLine line : linesOf.getOrDefault(order.getPurchaseOrderId(), List.of())) {
                List<PurchaseReceipt> onLine = byLine.get(line.getLineId());
                if (onLine == null) {
                    continue;
                }
                sum.linesReceived++;
                if (!lastDay(onLine).isAfter(line.getExpectedDate() == null ? last : line.getExpectedDate())) {
                    sum.linesOnTime++;
                }
            }
        }
        return sums.values().stream()
            .map(sum -> new Delivery(sum.supplierName, sum.received, sum.onTimeFirst, sum.onTimeLast, sum.lateNow, sum.linesReceived,
                sum.linesOnTime, sum.lateArrivals, sum.daysLate))
            .sorted(Comparator.comparing(Delivery::supplierName, String.CASE_INSENSITIVE_ORDER)).toList();
    }

    /** Orders placed on or after {@code since} (every one when null) at their lines' prices, most ordered first. */
    List<Spend> spend(LocalDate since) {
        Map<String, SpendSum> sums = new LinkedHashMap<>();
        for (PurchaseOrder order : orders) {
            if (!PLACED.contains(order.getStatus()) || order.getOrderedAt() == null) {
                continue;
            }
            if (since != null && order.getOrderedAt().atZoneSameInstant(zone).toLocalDate().isBefore(since)) {
                continue;
            }
            SpendSum sum = of(sums, order, SpendSum::new);
            sum.orders++;
            Map<String, BigDecimal> price = new LinkedHashMap<>();
            for (PurchaseOrderLine line : linesOf.getOrDefault(order.getPurchaseOrderId(), List.of())) {
                price.put(line.getLineId(), line.getUnitPrice());
                if (line.getUnitPrice() == null) {
                    sum.unpriced++;
                } else {
                    sum.ordered = add(sum.ordered, line.getQuantity(), line.getUnitPrice());
                }
            }
            for (PurchaseReceipt receipt : receiptsOf.getOrDefault(order.getPurchaseOrderId(), List.of())) {
                sum.received = add(sum.received, receipt.getQuantity(), price.get(receipt.getLineId()));
            }
            for (PurchaseReturn back : returnsOf.getOrDefault(order.getPurchaseOrderId(), List.of())) {
                sum.returned = add(sum.returned, back.getQuantity(), price.get(back.getLineId()));
            }
        }
        return sums.values().stream()
            .map(sum -> new Spend(sum.supplierName, sum.orders, rounded(sum.ordered), rounded(sum.received), rounded(sum.returned),
                sum.unpriced))
            .sorted(Comparator.comparing(Spend::ordered).reversed().thenComparing(Spend::supplierName, String.CASE_INSENSITIVE_ORDER)).toList();
    }

    /** What each supplier still owes back for returns until their credit is kept, most owed first. */
    List<Credit> credits() {
        Map<String, CreditSum> sums = new LinkedHashMap<>();
        for (PurchaseOrder order : orders) {
            List<PurchaseReturn> sentBack = returnsOf.getOrDefault(order.getPurchaseOrderId(), List.of());
            if (sentBack.isEmpty()) {
                continue;
            }
            Map<String, PurchaseOrderLine> lines = linesOf.getOrDefault(order.getPurchaseOrderId(), List.of()).stream()
                .collect(Collectors.toMap(PurchaseOrderLine::getLineId, Function.identity()));
            for (PurchaseReturn back : sentBack) {
                PurchaseOrderLine line = lines.get(back.getLineId());
                BigDecimal owed = owed(order, line, sentBack, back);
                if (owed.signum() <= 0) {
                    continue;
                }
                CreditSum sum = of(sums, order, CreditSum::new);
                sum.returns++;
                if (line == null || line.getUnitPrice() == null) {
                    sum.unpriced++;
                } else {
                    sum.due = add(sum.due, owed, line.getUnitPrice());
                }
            }
        }
        return sums.values().stream().map(sum -> new Credit(sum.supplierName, sum.returns, rounded(sum.due), sum.unpriced))
            .sorted(Comparator.comparing(Credit::due).reversed().thenComparing(Credit::supplierName, String.CASE_INSENSITIVE_ORDER)).toList();
    }

    /**
     * What of a return is still owed back: all of it unless it went back to be replaced; of a replacement, what a closed order will
     * not bring, the line's newest replacements first; nothing once its credit is kept (PO47).
     */
    private BigDecimal owed(PurchaseOrder order, PurchaseOrderLine line, List<PurchaseReturn> sentBack, PurchaseReturn back) {
        if (credited.contains(back.getReturnId())) {
            return BigDecimal.ZERO;
        }
        if (!"Y".equals(back.getReplacementYn())) {
            return back.getQuantity();
        }
        if (!PurchaseOrderService.CLOSED.equals(order.getStatus()) || line == null) {
            return BigDecimal.ZERO;
        }
        BigDecimal left = line.getReplacementQuantity().min(line.remaining().max(BigDecimal.ZERO));
        List<PurchaseReturn> newestFirst = sentBack.stream()
            .filter(one -> "Y".equals(one.getReplacementYn()) && Objects.equals(one.getLineId(), back.getLineId()))
            .sorted(Comparator.comparing(PurchaseReturn::getReturnedAt).thenComparing(PurchaseReturn::getReturnId).reversed()).toList();
        for (PurchaseReturn one : newestFirst) {
            BigDecimal owed = one.getQuantity().min(left);
            if (one.getReturnId().equals(back.getReturnId())) {
                return owed;
            }
            left = left.subtract(owed);
        }
        return BigDecimal.ZERO;
    }

    /** The order's date before any change; one first given after ordering counts as the first. */
    private LocalDate firstDate(PurchaseOrder order) {
        List<PurchaseOrderDateChange> moves = movesOf.getOrDefault(order.getPurchaseOrderId(), List.of());
        if (moves.isEmpty()) {
            return order.getExpectedDate();
        }
        if (moves.get(0).getPreviousDate() != null) {
            return moves.get(0).getPreviousDate();
        }
        return moves.stream().map(PurchaseOrderDateChange::getExpectedDate).filter(Objects::nonNull).findFirst().orElse(order.getExpectedDate());
    }

    private LocalDate lastDay(List<PurchaseReceipt> came) {
        return came.stream().map(PurchaseReceipt::getReceivedAt).max(Comparator.comparing(java.time.OffsetDateTime::toInstant)).orElseThrow()
            .atZoneSameInstant(zone).toLocalDate();
    }

    /** Added exactly, so that the order the rows are read in makes no difference; nothing for a line without a price. */
    private static BigDecimal add(BigDecimal sum, BigDecimal quantity, BigDecimal price) {
        return price == null ? sum : sum.add(quantity.multiply(price));
    }

    /** Four decimals, as the order values are kept; rounded once, when everything is added. */
    private static BigDecimal rounded(BigDecimal sum) {
        return sum.setScale(4, RoundingMode.HALF_UP);
    }

    private static <S extends Named> S of(Map<String, S> sums, PurchaseOrder order, Function<String, S> start) {
        String name = order.getSupplierName().trim();
        return sums.computeIfAbsent(name.toLowerCase(Locale.ROOT), key -> start.apply(name));
    }

    private static <T> Map<String, List<T>> by(List<T> all, Function<T, String> key) {
        Map<String, List<T>> found = new LinkedHashMap<>();
        all.forEach(one -> found.computeIfAbsent(key.apply(one), any -> new ArrayList<>()).add(one));
        return found;
    }

    private abstract static class Named {
        final String supplierName;

        Named(String supplierName) {
            this.supplierName = supplierName;
        }
    }

    private static final class DeliverySum extends Named {
        private int received;
        private int onTimeFirst;
        private int onTimeLast;
        private int lateNow;
        private int linesReceived;
        private int linesOnTime;
        private int lateArrivals;
        private long daysLate;

        DeliverySum(String supplierName) {
            super(supplierName);
        }
    }

    private static final class SpendSum extends Named {
        private int orders;
        private BigDecimal ordered = BigDecimal.ZERO;
        private BigDecimal received = BigDecimal.ZERO;
        private BigDecimal returned = BigDecimal.ZERO;
        private int unpriced;

        SpendSum(String supplierName) {
            super(supplierName);
        }
    }

    private static final class CreditSum extends Named {
        private int returns;
        private BigDecimal due = BigDecimal.ZERO;
        private int unpriced;

        CreditSum(String supplierName) {
            super(supplierName);
        }
    }
}
