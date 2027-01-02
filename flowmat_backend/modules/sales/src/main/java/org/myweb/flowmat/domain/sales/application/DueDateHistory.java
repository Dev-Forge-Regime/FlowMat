package org.myweb.flowmat.domain.sales.application;

import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.api.dto.response.SalesOrderDateChangeResponse;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderDateChange;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderLine;
import org.myweb.flowmat.domain.sales.repository.SalesOrderDateChangeRepository;
import org.springframework.stereotype.Component;

/** The due dates moved on confirmed orders (ADR-120 decision 4); the caller checks the project. */
@Component
@RequiredArgsConstructor
class DueDateHistory {
    private final SalesOrderDateChangeRepository changes;

    Map<String, List<SalesOrderDateChange>> of(Collection<String> salesOrderIds) {
        return salesOrderIds.isEmpty() ? Map.of() : changes.findAllBySalesOrderIdIn(salesOrderIds).stream()
            .collect(Collectors.groupingBy(SalesOrderDateChange::getSalesOrderId));
    }

    void add(List<SalesOrderDateChange> made) {
        changes.saveAllAndFlush(made);
    }

    /** Newest first; the order's own date before the lines moved with it. */
    static List<SalesOrderDateChangeResponse> shown(List<SalesOrderDateChange> changes, List<SalesOrderLine> lines) {
        Map<String, Integer> numbers = lines.stream().collect(Collectors.toMap(SalesOrderLine::getLineId, SalesOrderLine::getLineNo));
        return changes.stream()
            .map(one -> new SalesOrderDateChangeResponse(one.getChangeId(), one.getLineId(),
                one.getLineId() == null ? null : numbers.get(one.getLineId()), one.getPreviousDate(), one.getDueDate(), one.getReason(),
                one.getChangedBy(), one.getChangedAt()))
            .sorted(Comparator.comparing(SalesOrderDateChangeResponse::changedAt).reversed()
                .thenComparing(SalesOrderDateChangeResponse::lineNo, Comparator.nullsFirst(Comparator.naturalOrder())))
            .toList();
    }
}
