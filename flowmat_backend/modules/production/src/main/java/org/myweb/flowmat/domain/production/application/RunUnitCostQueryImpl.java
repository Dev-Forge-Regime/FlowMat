package org.myweb.flowmat.domain.production.application;

import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogItemView;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogQuery;
import org.myweb.flowmat.domain.catalog.application.publicapi.UnitConversion;
import org.myweb.flowmat.domain.inventory.application.publicapi.LotQuery;
import org.myweb.flowmat.domain.inventory.application.publicapi.LotView;
import org.myweb.flowmat.domain.production.api.dto.response.RunCostResponse;
import org.myweb.flowmat.domain.production.application.publicapi.RunUnitCostQuery;
import org.myweb.flowmat.domain.production.domain.entity.ProductionRun;
import org.myweb.flowmat.domain.production.domain.entity.ProductionRunEquipmentTime;
import org.myweb.flowmat.domain.production.domain.entity.ProductionRunItem;
import org.myweb.flowmat.domain.production.domain.entity.ProductionRunSetup;
import org.myweb.flowmat.domain.production.repository.ProductionRunEquipmentTimeRepository;
import org.myweb.flowmat.domain.production.repository.ProductionRunItemRepository;
import org.myweb.flowmat.domain.production.repository.ProductionRunRepository;
import org.myweb.flowmat.domain.production.repository.ProductionRunSetupRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * RunUnitCostQuery from the run's input cost, labor cost and equipment cost (running and setup time at the rate recorded with
 * each, ADR-078). An input from a LOT another run made costs that run's unit cost instead of the item price
 * (docs/architecture/adr/ADR-077-sales-margins.md). Runs, their recordings, LOTs and items are read once per level; each run is
 * costed once per call.
 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class RunUnitCostQueryImpl implements RunUnitCostQuery {
    private static final int SCALE = 4;

    private final ProductionRunRepository runs;
    private final ProductionRunItemRepository recordings;
    private final RunCostService material;
    private final RunLaborCostService labor;
    private final ProductionRunEquipmentTimeRepository equipmentTimes;
    private final ProductionRunSetupRepository setups;
    private final LotQuery lots;
    private final CatalogQuery catalog;
    private final UnitConversion units;

    @Override
    public Map<String, RunUnitCost> unitCosts(String projectId, Collection<String> productionRunIds) {
        Graph graph = read(projectId, productionRunIds);
        Map<String, RunUnitCost> found = new LinkedHashMap<>();
        for (String id : productionRunIds.stream().distinct().toList()) {
            if (graph.runs.containsKey(id)) {
                found.put(id, cost(id, graph, new HashSet<>()).answer());
            }
        }
        return found;
    }

    /** What was read: the runs, their inputs, and the LOTs and items of those inputs. */
    private static final class Graph {
        final Map<String, ProductionRun> runs = new HashMap<>();
        final Map<String, List<ProductionRunItem>> inputs = new HashMap<>();
        final Map<String, LotView> lots = new HashMap<>();
        final Map<String, CatalogItemView> items = new HashMap<>();
        final Map<String, Costed> costed = new HashMap<>();
        final UnitConversion.Table units;

        Graph(UnitConversion.Table units) {
            this.units = units;
        }

        /** The run that made the LOT this input came from; null for a bought LOT and for stock without one. */
        String producer(ProductionRunItem input) {
            LotView lot = input.getLotId() == null ? null : lots.get(input.getLotId());
            return lot == null ? null : lot.productionRunId();
        }
    }

    /** A run's answer, its unit cost before rounding, and how many runs deep its made inputs go, itself included. */
    private record Costed(RunUnitCost answer, BigDecimal exactPerUnit, int height) {
    }

    /**
     * Level by level from the asked runs down to the makers of their inputs. One level past {@link #MAX_LEVELS} is read, so
     * that a by-product LOT there still takes its item price.
     */
    private Graph read(String projectId, Collection<String> productionRunIds) {
        Graph graph = new Graph(units.table());
        Set<String> seen = new HashSet<>();
        List<String> level = productionRunIds.stream().distinct().toList();
        for (int depth = 1; depth <= MAX_LEVELS + 1 && !level.isEmpty(); depth++) {
            seen.addAll(level);
            List<ProductionRun> read = runs.findAllById(level).stream()
                .filter(run -> "N".equals(run.getDeletedYn()) && projectId.equals(run.getProjectId()) && run.affectsPhysicalState())
                .toList();
            read.forEach(run -> graph.runs.put(run.getProductionRunId(), run));
            if (depth > MAX_LEVELS || read.isEmpty()) {
                break;
            }
            List<ProductionRunItem> inputs = RunCostService.inputs(recordings.findAllByProductionRunIdInOrderByProductionRunItemIdAsc(
                read.stream().map(ProductionRun::getProductionRunId).toList()));
            graph.inputs.putAll(inputs.stream().collect(Collectors.groupingBy(ProductionRunItem::getProductionRunId)));
            lots.findLots(inputs.stream().map(ProductionRunItem::getLotId).filter(Objects::nonNull)
                    .filter(id -> !graph.lots.containsKey(id)).distinct().toList()).values().stream()
                .filter(lot -> projectId.equals(lot.projectId()))
                .forEach(lot -> graph.lots.put(lot.lotId(), lot));
            graph.items.putAll(catalog.findItems(inputs.stream().filter(input -> graph.producer(input) != null)
                .map(ProductionRunItem::getItemId).filter(id -> !graph.items.containsKey(id)).distinct().toList()));
            level = inputs.stream().map(graph::producer).filter(Objects::nonNull).filter(id -> !seen.contains(id)).distinct().toList();
        }
        return graph;
    }

    /** {@code above} holds the runs being costed on the way here: meeting one of them again is a loop, and unknown. */
    private Costed cost(String id, Graph graph, Set<String> above) {
        Costed done = graph.costed.get(id);
        if (done != null) {
            return done;
        }
        ProductionRun run = graph.runs.get(id);
        above.add(id);
        List<ProductionRunItem> priced = new ArrayList<>();
        BigDecimal made = BigDecimal.ZERO;
        boolean madeKnown = true;
        int height = 1;
        Set<String> unknownLots = new LinkedHashSet<>();
        for (ProductionRunItem input : graph.inputs.getOrDefault(id, List.of())) {
            String producerId = graph.producer(input);
            ProductionRun producer = producerId == null ? null : graph.runs.get(producerId);
            // A bought LOT, stock without one, and a by-product LOT cost their item price.
            if (producerId == null || producer != null && producer.getTargetItemId() != null
                && !producer.getTargetItemId().equals(input.getItemId())) {
                priced.add(input);
                continue;
            }
            String lotNo = graph.lots.get(input.getLotId()).lotNo();
            Costed below = producer == null || above.contains(producerId) ? null : cost(producerId, graph, above);
            if (below == null || below.exactPerUnit() == null || below.height() >= MAX_LEVELS) {
                madeKnown = false;
                unknownLots.addAll(below == null || below.answer().unknownInputLotNos().isEmpty()
                    ? List.of(lotNo) : below.answer().unknownInputLotNos());
                continue;
            }
            height = Math.max(height, below.height() + 1);
            BigDecimal quantity = inItemUnit(input, graph, run.getProjectId());
            if (quantity == null) {
                madeKnown = false;
                unknownLots.add(lotNo);
            } else {
                made = made.add(quantity.multiply(below.exactPerUnit()));
            }
        }
        above.remove(id);

        RunCostResponse bought = material.costOf(run, priced, graph.units);
        RunLaborCostService.LaborTotal worked = labor.totalOf(run);
        List<BigDecimal> machine = new ArrayList<>();
        equipmentTimes.findAllByProductionRunIdOrderByRecordedAtAscRunEquipmentTimeIdAsc(id).stream()
            .filter(time -> !time.isCancelled()).map(ProductionRunEquipmentTime::getRunningCost).forEach(machine::add);
        setups.findAllByProductionRunIdOrderByRecordedAtAscRunSetupIdAsc(id).stream()
            .filter(setup -> !setup.isCancelled()).map(ProductionRunSetup::getSetupCost).forEach(machine::add);
        boolean machineKnown = machine.stream().allMatch(Objects::nonNull);
        BigDecimal equipment = machine.stream().filter(Objects::nonNull).reduce(BigDecimal.ZERO, BigDecimal::add)
            .setScale(SCALE, RoundingMode.HALF_UP);
        BigDecimal output = run.getActualOutputQty();
        BigDecimal materialCost = bought.materialCost().add(made);
        boolean known = madeKnown && bought.costComplete() && worked.complete() && machineKnown && output != null
            && output.signum() > 0;
        BigDecimal total = materialCost.add(worked.cost()).add(equipment);
        Costed costed = new Costed(new RunUnitCost(id, run.getTargetItemId(), materialCost.setScale(SCALE, RoundingMode.HALF_UP),
            worked.cost(), equipment, output, known ? total.divide(output, SCALE, RoundingMode.HALF_UP) : null,
            List.copyOf(unknownLots)), known ? total.divide(output, MathContext.DECIMAL128) : null, height);
        graph.costed.put(id, costed);
        return costed;
    }

    /** The recorded quantity in the item's unit; null when it cannot be told. */
    private static BigDecimal inItemUnit(ProductionRunItem input, Graph graph, String projectId) {
        CatalogItemView item = graph.items.get(input.getItemId());
        if (item == null || !projectId.equals(item.projectId())) {
            return null;
        }
        try {
            return graph.units.toItemUnit(input.getActualQty(), input.getUnit(), item.unitId()).quantity();
        } catch (BusinessException exception) {
            return null;
        }
    }
}
