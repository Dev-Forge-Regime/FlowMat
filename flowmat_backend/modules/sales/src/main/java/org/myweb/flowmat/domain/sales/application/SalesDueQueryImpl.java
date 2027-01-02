package org.myweb.flowmat.domain.sales.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.application.publicapi.SalesDueQuery;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrder;
import org.myweb.flowmat.domain.sales.repository.SalesOrderLineRepository;
import org.myweb.flowmat.domain.sales.repository.SalesOrderLineRepository.ConfirmedLine;
import org.myweb.flowmat.domain.sales.repository.SalesOrderRepository;
import org.myweb.flowmat.domain.sales.repository.SalesShipmentRepository;
import org.myweb.flowmat.global.util.InBatches;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
class SalesDueQueryImpl implements SalesDueQuery {
    private final SalesOrderRepository orders;
    private final SalesOrderLineRepository lines;
    private final SalesShipmentRepository shipments;

    @Override
    public List<OrderDue> ordersDue(String projectId, LocalDate until) {
        List<OrderDue> due = new ArrayList<>();
        leftByDay(projectId).forEach((order, byDay) -> {
            Map<LocalDate, BigDecimal> reached = byDay.entrySet().stream()
                .filter(day -> day.getKey().isPresent() && !day.getKey().get().isAfter(until))
                .collect(Collectors.toMap(day -> day.getKey().get(), Map.Entry::getValue));
            if (!reached.isEmpty()) {
                due.add(new OrderDue(order.getSalesOrderId(), order.getOrderNumber(), order.getPartnerName(), Collections.min(reached.keySet()),
                    reached.values().stream().reduce(BigDecimal.ZERO, BigDecimal::add)));
            }
        });
        return due;
    }

    @Override
    public List<OrderLeft> ordersLeft(String projectId) {
        return leftByDay(projectId).entrySet().stream().flatMap(one -> one.getValue().entrySet().stream()
            .map(day -> new OrderLeft(one.getKey().getSalesOrderId(), one.getKey().getPartnerId(), day.getKey().orElse(null), day.getValue())))
            .toList();
    }

    /** What is left to ship at the order's prices, by order and the day its lines are due (ADR-120 decision 2). */
    private Map<SalesOrder, Map<Optional<LocalDate>, BigDecimal>> leftByDay(String projectId) {
        Map<String, List<ConfirmedLine>> open = lines.findConfirmedLines(projectId).stream()
            .filter(line -> SalesOrderSearchService.remaining(line).signum() > 0)
            .collect(Collectors.groupingBy(ConfirmedLine::getSalesOrderId));
        return InBatches.of(open.keySet(), orders::findAllById).stream().collect(Collectors.toMap(Function.identity(),
            order -> open.get(order.getSalesOrderId()).stream().collect(Collectors.groupingBy(
                line -> Optional.ofNullable(line.getOwnDueDate() != null ? line.getOwnDueDate() : order.getDueDate()),
                Collectors.reducing(BigDecimal.ZERO, line -> SalesOrderSearchService.remaining(line).multiply(line.getUnitPrice()), BigDecimal::add)))));
    }

    @Override
    public Set<String> shippedIds(String projectId) {
        return shipments.findShippedIds(projectId).stream().collect(Collectors.toSet());
    }
}
