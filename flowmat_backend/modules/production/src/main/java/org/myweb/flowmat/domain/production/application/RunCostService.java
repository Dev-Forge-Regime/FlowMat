package org.myweb.flowmat.domain.production.application;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.catalog.application.publicapi.UnitConversion;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogItemView;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogQuery;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogUnitCostQuery;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogUnitCostView;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogUnitCostView.CostBasis;
import org.myweb.flowmat.domain.production.api.dto.response.RunCostResponse;
import org.myweb.flowmat.domain.production.domain.entity.ProductionRun;
import org.myweb.flowmat.domain.production.domain.entity.ProductionRunItem;
import org.myweb.flowmat.domain.production.repository.ProductionRunItemRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Read-time input cost: current prices while open, original end-time prices once finished (decision D+). */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class RunCostService {
    private static final int SCALE = 4;
    private final ProductionRunItemRepository productionRunItemRepository;
    private final CatalogQuery catalogQuery;
    private final CatalogUnitCostQuery unitCosts;
    private final UnitConversion unitConverter;

    /** The cost at item prices without an access check, for a caller that has checked the project itself. */
    RunCostResponse costOf(ProductionRun run) {
        List<ProductionRunItem> recordings = inputs(productionRunItemRepository
            .findAllByProductionRunIdOrderByProductionRunItemIdAsc(run.getProductionRunId()));
        List<String> ids = recordings.stream().map(ProductionRunItem::getItemId).distinct().toList();
        return costOf(run, recordings, new Reading(catalogQuery.findItems(ids),
            (wanted, at) -> unitCosts.findUnitCostsAt(run.getProjectId(), wanted, at), unitConverter::toItemUnit), row -> null)
            .response();
    }

    /** The recordings that count as inputs: not cancelled, with an actual quantity. */
    static List<ProductionRunItem> inputs(List<ProductionRunItem> recordings) {
        return recordings.stream()
            .filter(row -> "input".equals(row.getDirection()) && !row.isCancelled() && row.getActualQty() != null).toList();
    }

    /** What costing reads, so that a caller costing many runs reads it once. */
    record Reading(Map<String, CatalogItemView> items, CatalogUnitCostQuery.Prices prices, UnitConversion.Table units) {
    }

    /** An input from a LOT another run made: that run's unit cost, null when unknown, and whether it rests on estimated prices. */
    record Made(BigDecimal unitCost, boolean estimated) {
    }

    /** The response, and its known total before the made part is rounded. */
    record Costing(RunCostResponse response, BigDecimal exactTotal) {
    }

    private static final class Sum {
        BigDecimal priced = BigDecimal.ZERO;
        BigDecimal madeQuantity = BigDecimal.ZERO;
        BigDecimal madeCost = BigDecimal.ZERO;
        boolean boughtAny;
        boolean madeAny;
        boolean madeKnown = true;
        boolean estimated;
        boolean convertible = true;
    }

    /** {@code made} answers for an input that came from a made LOT, and null for one that costs its item price. */
    Costing costOf(ProductionRun run, List<ProductionRunItem> recordings, Reading reading, Function<ProductionRunItem, Made> made) {
        boolean finished = "finished".equalsIgnoreCase(run.getRunStatus());
        OffsetDateTime basisAt = finished ? run.getActualEndAt() : null;
        CostBasis basis = !finished ? CostBasis.CURRENT : basisAt == null ? CostBasis.ESTIMATED : CostBasis.HISTORICAL;
        CostBasis runBasis = basis;
        Map<String, CatalogItemView> items = reading.items();
        Map<String, CatalogUnitCostView> prices = reading.prices()
            .at(recordings.stream().map(ProductionRunItem::getItemId).distinct().toList(), basisAt);
        Map<String, Sum> sums = new LinkedHashMap<>();
        boolean anyMade = false;
        for (ProductionRunItem recording : recordings) {
            String id = recording.getItemId();
            CatalogItemView item = items.get(id);
            Sum sum = sums.computeIfAbsent(id, key -> new Sum());
            Made from = made.apply(recording);
            anyMade |= from != null;
            if (from == null) sum.boughtAny = true;
            else sum.madeAny = true;
            if (item == null || !run.getProjectId().equals(item.projectId())) {
                sum.convertible = false;
                continue; // Invalid historical references stay incomplete and reveal no other project's metadata.
            }
            try {
                BigDecimal quantity = reading.units().toItemUnit(recording.getActualQty(), recording.getUnit(), item.unitId()).quantity();
                if (from == null) {
                    sum.priced = sum.priced.add(quantity);
                } else {
                    sum.madeQuantity = sum.madeQuantity.add(quantity);
                    sum.estimated |= from.estimated();
                    if (from.unitCost() == null) sum.madeKnown = false;
                    else sum.madeCost = sum.madeCost.add(quantity.multiply(from.unitCost()));
                }
            } catch (BusinessException exception) { sum.convertible = false; }
        }
        List<RunCostResponse.Line> lines = new ArrayList<>();
        BigDecimal total = BigDecimal.ZERO;
        BigDecimal exactTotal = BigDecimal.ZERO;
        boolean complete = true;
        for (Map.Entry<String, Sum> entry : sums.entrySet()) {
            String id = entry.getKey();
            Sum sum = entry.getValue();
            CatalogItemView item = items.get(id);
            if (item != null && !run.getProjectId().equals(item.projectId())) item = null;
            CatalogUnitCostView price = prices.get(id);
            BigDecimal priced = sum.priced.setScale(SCALE, RoundingMode.HALF_UP);
            BigDecimal quantity = sum.priced.add(sum.madeQuantity).setScale(SCALE, RoundingMode.HALF_UP);
            BigDecimal itemPrice = price != null && price.unitCost() != null && price.unitCost().signum() > 0 ? price.unitCost() : null;
            boolean known = sum.convertible && sum.madeKnown && (!sum.boughtAny || itemPrice != null);
            BigDecimal exact = null;
            if (known) {
                exact = sum.boughtAny ? priced.multiply(itemPrice).setScale(SCALE, RoundingMode.HALF_UP) : BigDecimal.ZERO;
                exact = exact.add(sum.madeCost);
            }
            BigDecimal cost = exact == null ? null : exact.setScale(SCALE, RoundingMode.HALF_UP);
            BigDecimal unitCost = !sum.madeAny ? itemPrice
                : cost == null || quantity.signum() == 0 ? null : cost.divide(quantity, SCALE, RoundingMode.HALF_UP);
            CostBasis lineBasis = !sum.boughtAny ? runBasis
                : !finished ? CostBasis.CURRENT : basisAt == null || price == null ? CostBasis.ESTIMATED : price.costBasis();
            if (sum.estimated) lineBasis = CostBasis.ESTIMATED;
            if (lineBasis == CostBasis.ESTIMATED) basis = CostBasis.ESTIMATED;
            if (cost == null) complete = false;
            else {
                total = total.add(cost);
                exactTotal = exactTotal.add(exact);
            }
            lines.add(new RunCostResponse.Line(id, item == null ? id : item.itemCode(), item == null ? null : item.itemName(),
                sum.convertible ? quantity : null, item == null ? null : item.unitCode(), unitCost, cost, lineBasis,
                !sum.madeAny ? "ITEM_PRICE" : sum.boughtAny ? "MIXED" : "MADE_RUN"));
        }
        BigDecimal output = run.getActualOutputQty();
        BigDecimal perUnit = complete && output != null && output.signum() > 0 ? total.divide(output, SCALE, RoundingMode.HALF_UP) : null;
        return new Costing(new RunCostResponse(run.getProductionRunId(), total.setScale(SCALE, RoundingMode.HALF_UP), complete, output,
            perUnit, lines, basisAt, basis, basis == CostBasis.ESTIMATED, anyMade ? "APPLIED" : null), exactTotal);
    }
}
