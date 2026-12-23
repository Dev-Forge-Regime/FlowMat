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
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogQuery;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogUnitCostQuery;
import org.myweb.flowmat.domain.catalog.application.publicapi.UnitConversion;
import org.myweb.flowmat.domain.inventory.application.publicapi.LotQuery;
import org.myweb.flowmat.domain.inventory.application.publicapi.LotView;
import org.myweb.flowmat.domain.production.api.dto.response.RunCostResponse;
import org.myweb.flowmat.domain.production.application.publicapi.RunUnitCostQuery;
import org.myweb.flowmat.domain.production.domain.entity.ProductionRun;
import org.myweb.flowmat.domain.production.domain.entity.ProductionRunItem;
import org.myweb.flowmat.domain.production.repository.ProductionRunEquipmentTimeRepository;
import org.myweb.flowmat.domain.production.repository.ProductionRunItemRepository;
import org.myweb.flowmat.domain.production.repository.ProductionRunRepository;
import org.myweb.flowmat.domain.production.repository.ProductionRunSetupRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * RunUnitCostQuery from the run's input cost, labor cost and equipment cost (running and setup time at the rate recorded with
 * each, ADR-078). An input from a LOT another run made costs that run's unit cost instead of the item price
 * (docs/architecture/adr/ADR-077-sales-margins.md). Runs, their recordings and LOTs are read once per level; labor, machine
 * time, items and prices once for all the runs together; each run is costed once per call.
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
    private final CatalogUnitCostQuery unitCosts;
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

    /** The run's inputs as its screen shows them to the owner: the same costs its unit cost is made of. */
    RunCostResponse inputCost(ProductionRun run) {
        Graph graph = read(run.getProjectId(), List.of(run.getProductionRunId()));
        // A simulation or test run has no unit cost; its recordings are shown at item prices.
        if (!graph.runs.containsKey(run.getProductionRunId())) {
            return material.costOf(run);
        }
        return cost(run.getProductionRunId(), graph, new HashSet<>()).inputs();
    }

    /** Whether any input of the run would cost another run's unit cost rather than its item price. */
    boolean tookMadeLots(ProductionRun run) {
        List<ProductionRunItem> inputs = RunCostService.inputs(recordings.findAllByProductionRunIdInOrderByProductionRunItemIdAsc(
            List.of(run.getProductionRunId())));
        Graph graph = new Graph();
        readLots(graph, run.getProjectId(), inputs);
        runs.findAllById(inputs.stream().map(graph::producer).filter(Objects::nonNull).distinct().toList())
            .forEach(producer -> graph.runs.put(producer.getProductionRunId(), producer));
        return run.affectsPhysicalState() && inputs.stream().anyMatch(input -> !takesItemPrice(input, graph));
    }

    /** A bought LOT, stock without one, and a by-product LOT cost their item price. */
    private static boolean takesItemPrice(ProductionRunItem input, Graph graph) {
        String producerId = graph.producer(input);
        if (producerId == null) {
            return true;
        }
        ProductionRun producer = graph.runs.get(producerId);
        return producer != null && producer.getTargetItemId() != null && !producer.getTargetItemId().equals(input.getItemId());
    }

    /** What was read: the runs, their inputs and those inputs' LOTs, then what each run is priced from. */
    private static final class Graph {
        final Map<String, ProductionRun> runs = new HashMap<>();
        final Map<String, List<ProductionRunItem>> inputs = new HashMap<>();
        final Map<String, LotView> lots = new HashMap<>();
        final Map<String, List<BigDecimal>> machine = new HashMap<>();
        final Map<String, Costed> costed = new HashMap<>();
        Map<String, RunLaborCostService.LaborTotal> labor;
        RunCostService.Reading reading;

        /** The run that made the LOT this input came from; null for a bought LOT and for stock without one. */
        String producer(ProductionRunItem input) {
            LotView lot = input.getLotId() == null ? null : lots.get(input.getLotId());
            return lot == null ? null : lot.productionRunId();
        }
    }

    /**
     * A run's answer and input cost, its unit cost before rounding, and how many runs deep its made inputs go, itself
     * included.
     */
    private record Costed(RunUnitCost answer, RunCostResponse inputs, BigDecimal exactPerUnit, int height) {
    }

    /**
     * Level by level from the asked runs down to the makers of their inputs. One level past {@link #MAX_LEVELS} is read, so
     * that a by-product LOT there still takes its item price.
     */
    private Graph read(String projectId, Collection<String> productionRunIds) {
        Graph graph = new Graph();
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
            readLots(graph, projectId, inputs);
            level = inputs.stream().map(graph::producer).filter(Objects::nonNull).filter(id -> !seen.contains(id)).distinct().toList();
        }
        readPrices(graph, projectId);
        return graph;
    }

    private void readLots(Graph graph, String projectId, List<ProductionRunItem> inputs) {
        lots.findLots(inputs.stream().map(ProductionRunItem::getLotId).filter(Objects::nonNull)
                .filter(id -> !graph.lots.containsKey(id)).distinct().toList()).values().stream()
            .filter(lot -> projectId.equals(lot.projectId()))
            .forEach(lot -> graph.lots.put(lot.lotId(), lot));
    }

    /** What the runs read are priced from, for all of them at once. */
    private void readPrices(Graph graph, String projectId) {
        graph.labor = labor.totalsOf(projectId, List.copyOf(graph.runs.values()));
        if (!graph.runs.isEmpty()) {
            equipmentTimes.findAllByProductionRunIdIn(graph.runs.keySet()).stream().filter(time -> !time.isCancelled())
                .forEach(time -> graph.machine.computeIfAbsent(time.getProductionRunId(), id -> new ArrayList<>())
                    .add(time.getRunningCost()));
            setups.findAllByProductionRunIdIn(graph.runs.keySet()).stream().filter(setup -> !setup.isCancelled())
                .forEach(setup -> graph.machine.computeIfAbsent(setup.getProductionRunId(), id -> new ArrayList<>())
                    .add(setup.getSetupCost()));
        }
        List<String> items = graph.inputs.values().stream().flatMap(List::stream).map(ProductionRunItem::getItemId).distinct()
            .toList();
        graph.reading = new RunCostService.Reading(catalog.findItems(items), unitCosts.prices(projectId, items), units.table());
    }

    /** {@code above} holds the runs being costed on the way here: meeting one of them again is a loop, and unknown. */
    private Costed cost(String id, Graph graph, Set<String> above) {
        Costed done = graph.costed.get(id);
        if (done != null) {
            return done;
        }
        ProductionRun run = graph.runs.get(id);
        above.add(id);
        Map<String, RunCostService.Made> made = new HashMap<>();
        int height = 1;
        Set<String> unknownLots = new LinkedHashSet<>();
        List<ProductionRunItem> inputs = graph.inputs.getOrDefault(id, List.of());
        for (ProductionRunItem input : inputs) {
            if (takesItemPrice(input, graph)) {
                continue;
            }
            String producerId = graph.producer(input);
            String lotNo = graph.lots.get(input.getLotId()).lotNo();
            Costed below = !graph.runs.containsKey(producerId) || above.contains(producerId)
                ? null : cost(producerId, graph, above);
            if (below == null || below.exactPerUnit() == null || below.height() >= MAX_LEVELS) {
                made.put(input.getProductionRunItemId(), new RunCostService.Made(null, false));
                unknownLots.addAll(below == null || below.answer().unknownInputLotNos().isEmpty()
                    ? List.of(lotNo) : below.answer().unknownInputLotNos());
            } else {
                height = Math.max(height, below.height() + 1);
                made.put(input.getProductionRunItemId(),
                    new RunCostService.Made(below.exactPerUnit(), below.inputs().estimated()));
            }
        }
        above.remove(id);

        RunCostService.Costing costing = material.costOf(run, inputs, graph.reading,
            input -> made.get(input.getProductionRunItemId()));
        // A made input that could not be converted to its item's unit: name its LOT too.
        inputs.stream().filter(input -> made.containsKey(input.getProductionRunItemId()))
            .filter(input -> costing.response().lines().stream()
                .anyMatch(line -> line.itemId().equals(input.getItemId()) && line.quantity() == null))
            .forEach(input -> unknownLots.add(graph.lots.get(input.getLotId()).lotNo()));
        RunLaborCostService.LaborTotal worked = graph.labor.get(id);
        List<BigDecimal> machine = graph.machine.getOrDefault(id, List.of());
        boolean machineKnown = machine.stream().allMatch(Objects::nonNull);
        BigDecimal equipment = machine.stream().filter(Objects::nonNull).reduce(BigDecimal.ZERO, BigDecimal::add)
            .setScale(SCALE, RoundingMode.HALF_UP);
        BigDecimal output = run.getActualOutputQty();
        boolean known = costing.response().costComplete() && worked.complete() && machineKnown && output != null
            && output.signum() > 0;
        BigDecimal total = costing.exactTotal().add(worked.cost()).add(equipment);
        Costed costed = new Costed(new RunUnitCost(id, run.getTargetItemId(), costing.response().materialCost(), worked.cost(),
            equipment, output, known ? total.divide(output, SCALE, RoundingMode.HALF_UP) : null, List.copyOf(unknownLots)),
            costing.response(), known ? total.divide(output, MathContext.DECIMAL128) : null, height);
        graph.costed.put(id, costed);
        return costed;
    }
}
