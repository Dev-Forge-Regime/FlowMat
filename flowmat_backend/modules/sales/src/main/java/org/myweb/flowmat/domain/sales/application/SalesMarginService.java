package org.myweb.flowmat.domain.sales.application;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogUnitCostQuery;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogUnitCostView;
import org.myweb.flowmat.domain.inventory.application.publicapi.LotQuery;
import org.myweb.flowmat.domain.inventory.application.publicapi.LotView;
import org.myweb.flowmat.domain.production.application.publicapi.RunUnitCostQuery;
import org.myweb.flowmat.domain.production.application.publicapi.RunUnitCostQuery.RunUnitCost;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.domain.sales.api.dto.response.SalesMarginResponse;
import org.myweb.flowmat.domain.sales.application.publicapi.ShipmentAllowanceSource;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrder;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderLine;
import org.myweb.flowmat.domain.sales.domain.entity.SalesReturn;
import org.myweb.flowmat.domain.sales.domain.entity.SalesShipment;
import org.myweb.flowmat.domain.sales.domain.entity.SalesShipmentLine;
import org.myweb.flowmat.domain.sales.repository.SalesOrderLineRepository;
import org.myweb.flowmat.domain.sales.repository.SalesOrderRepository;
import org.myweb.flowmat.domain.sales.repository.SalesReturnRepository;
import org.myweb.flowmat.domain.sales.repository.SalesShipmentLineRepository;
import org.myweb.flowmat.domain.sales.repository.SalesShipmentRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 수주 손익(docs/architecture/adr/ADR-077-sales-margins.md): 기간 안에 보낸 출하마다 되돌아온 것을 뺀 수량의 매출(출하 단가)과
 * 원가. 실행의 주 제품 LOT는 그 실행의 단위 원가((투입 + 인건비 + 설비비) ÷ 산출, 투입이 만든 LOT면 만든 실행을 따라간다),
 * 부산물처럼 주 제품이 아닌 LOT, 산 LOT,
 * LOT 없는 재고는 출하일의 품목 단가다. 읽을 때 계산하고
 * 저장하지 않는다. 매출에서는 그 출하 줄의 할인 공제(ADR-094)를 뺀다. 인건비가 들어가므로 프로젝트 소유자만 본다.
 */
@Service
@RequiredArgsConstructor
public class SalesMarginService {
    static final String PRODUCTION = "production";
    static final String UNIT_COST = "unit_cost";
    static final String MIXED = "mixed";
    static final String UNKNOWN = "unknown";

    private final SalesOrderRepository orders;
    private final SalesOrderLineRepository orderLines;
    private final SalesShipmentRepository shipments;
    private final SalesShipmentLineRepository shipmentLines;
    private final SalesReturnRepository returns;
    private final LotQuery lots;
    private final RunUnitCostQuery runCosts;
    private final CatalogUnitCostQuery unitCosts;
    private final ProjectCalendarQuery calendar;
    private final ShipmentAllowanceSource allowances;
    private final ProjectAccess access;

    /** The project's orders with something shipped between from and to (either may be left out), newest order first. */
    @Transactional(readOnly = true)
    public List<SalesMarginResponse> margins(String projectId, LocalDate from, LocalDate to) {
        if (projectId == null || projectId.isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        if (from != null && to != null && to.isBefore(from)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "to cannot be before from.");
        }
        String project = projectId.trim();
        access.requireProjectOwnerAccess(project);
        Map<String, SalesShipment> shipped = shipments.findAllByProjectId(project).stream()
            .filter(one -> SalesShipment.SHIPPED.equals(one.getStatus()))
            .filter(one -> (from == null || !one.getShippedOn().isBefore(from)) && (to == null || !one.getShippedOn().isAfter(to)))
            .collect(Collectors.toMap(SalesShipment::getShipmentId, Function.identity()));
        if (shipped.isEmpty()) {
            return List.of();
        }
        List<SalesShipmentLine> sent = shipmentLines.findAllByShipmentIdIn(shipped.keySet());
        Map<String, BigDecimal> back = returns.findAllByShipmentLineIdIn(sent.stream().map(SalesShipmentLine::getLineId).toList()).stream()
            .filter(SalesReturn::live)
            .collect(Collectors.groupingBy(SalesReturn::getShipmentLineId,
                Collectors.reducing(BigDecimal.ZERO, SalesReturn::getQuantity, BigDecimal::add)));
        Map<String, BigDecimal> reduced = allowances.allowances(project, sent.stream().map(SalesShipmentLine::getLineId).toList());
        Map<String, LotView> lotOf = lots.findLots(sent.stream().map(SalesShipmentLine::getLotId).filter(Objects::nonNull).distinct().toList());
        Map<String, RunUnitCost> runOf = runCosts.unitCosts(project, lotOf.values().stream().map(LotView::productionRunId)
            .filter(Objects::nonNull).distinct().toList());
        Prices prices = new Prices(project, calendar.zone(project));

        Map<String, Line> byOrderLine = new LinkedHashMap<>();
        for (SalesShipmentLine line : sent) {
            BigDecimal quantity = line.getQuantity().subtract(back.getOrDefault(line.getLineId(), BigDecimal.ZERO));
            if (quantity.signum() <= 0) {
                continue;
            }
            Line row = byOrderLine.computeIfAbsent(line.getOrderLineId(), id -> new Line());
            row.quantity = row.quantity.add(quantity);
            row.revenue = row.revenue.add(won(quantity.multiply(line.getUnitPrice()))
                .subtract(reduced.getOrDefault(line.getLineId(), BigDecimal.ZERO)));
            LotView lot = line.getLotId() == null ? null : lotOf.get(line.getLotId());
            BigDecimal perUnit;
            String basis;
            RunUnitCost run = lot == null || lot.productionRunId() == null ? null : runOf.get(lot.productionRunId());
            // A by-product LOT names the run too, but that run's unit cost is its main product's.
            if (lot != null && lot.productionRunId() != null && (run == null || run.costs(line.getItemId()))) {
                perUnit = run == null ? null : run.perUnit();
                basis = PRODUCTION;
            } else {
                perUnit = prices.on(line.getItemId(), shipped.get(line.getShipmentId()).getShippedOn());
                basis = UNIT_COST;
            }
            if (perUnit == null) {
                row.complete = false;
                if (run != null && PRODUCTION.equals(basis) && !run.unknownInputLotNos().isEmpty()) {
                    row.unknownLots.addAll(run.unknownInputLotNos());
                } else if (lot != null) {
                    row.unknownLots.add(lot.lotNo());
                }
            } else {
                row.cost = row.cost.add(won(quantity.multiply(perUnit)));
                row.basis = row.basis == null || row.basis.equals(basis) ? basis : MIXED;
            }
        }

        Map<String, SalesOrderLine> orderLineOf = orderLines.findAllById(byOrderLine.keySet()).stream()
            .collect(Collectors.toMap(SalesOrderLine::getLineId, Function.identity()));
        Map<String, List<String>> linesOfOrder = new HashMap<>();
        byOrderLine.keySet().stream().filter(orderLineOf::containsKey)
            .forEach(id -> linesOfOrder.computeIfAbsent(orderLineOf.get(id).getSalesOrderId(), order -> new ArrayList<>()).add(id));
        List<SalesMarginResponse> found = new ArrayList<>();
        for (SalesOrder order : orders.findAllById(linesOfOrder.keySet())) {
            List<SalesMarginResponse.Line> rows = linesOfOrder.get(order.getSalesOrderId()).stream()
                .map(orderLineOf::get)
                .sorted(Comparator.comparingInt(SalesOrderLine::getLineNo))
                .map(one -> {
                    Line row = byOrderLine.get(one.getLineId());
                    return new SalesMarginResponse.Line(one.getLineId(), one.getLineNo(), one.getItemCode(), one.getItemName(),
                        one.getUnitCode(), row.quantity, row.revenue, row.cost, row.complete, row.basis == null ? UNKNOWN : row.basis,
                        List.copyOf(row.unknownLots));
                }).toList();
            BigDecimal revenue = rows.stream().map(SalesMarginResponse.Line::revenue).reduce(BigDecimal.ZERO, BigDecimal::add);
            BigDecimal cost = rows.stream().map(SalesMarginResponse.Line::cost).reduce(BigDecimal.ZERO, BigDecimal::add);
            boolean complete = rows.stream().allMatch(SalesMarginResponse.Line::costComplete);
            found.add(new SalesMarginResponse(order.getSalesOrderId(), order.getOrderNumber(), order.getPartnerName(), order.getStatus(),
                revenue, cost, complete ? revenue.subtract(cost) : null, complete, rows));
        }
        found.sort(Comparator.comparing(SalesMarginResponse::orderNumber, DocumentNumbers.ORDER).reversed());
        return found;
    }

    private static BigDecimal won(BigDecimal amount) {
        return amount.setScale(0, RoundingMode.HALF_UP);
    }

    private static final class Line {
        BigDecimal quantity = BigDecimal.ZERO;
        BigDecimal revenue = BigDecimal.ZERO;
        BigDecimal cost = BigDecimal.ZERO;
        boolean complete = true;
        String basis;
        final Set<String> unknownLots = new TreeSet<>();
    }

    /** Item prices at the end of each ship day, one catalog read per day. */
    private final class Prices {
        private final String project;
        private final ZoneId zone;
        private final Map<LocalDate, Map<String, CatalogUnitCostView>> byDay = new HashMap<>();

        Prices(String project, ZoneId zone) {
            this.project = project;
            this.zone = zone;
        }

        BigDecimal on(String itemId, LocalDate day) {
            Map<String, CatalogUnitCostView> prices = byDay.computeIfAbsent(day, d -> new HashMap<>());
            if (!prices.containsKey(itemId)) {
                OffsetDateTime end = d(day).minusNanos(1000);
                prices.putAll(unitCosts.findUnitCostsAt(project, List.of(itemId), end));
                prices.putIfAbsent(itemId, null);
            }
            CatalogUnitCostView price = prices.get(itemId);
            return price == null || price.unitCost() == null || price.unitCost().signum() <= 0 ? null : price.unitCost();
        }

        private OffsetDateTime d(LocalDate day) {
            return day.plusDays(1).atStartOfDay(zone).toOffsetDateTime();
        }
    }
}
