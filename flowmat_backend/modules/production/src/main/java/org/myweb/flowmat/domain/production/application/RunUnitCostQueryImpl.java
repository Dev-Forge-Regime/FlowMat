package org.myweb.flowmat.domain.production.application;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.production.api.dto.response.RunCostResponse;
import org.myweb.flowmat.domain.production.application.publicapi.RunUnitCostQuery;
import org.myweb.flowmat.domain.production.domain.entity.ProductionRun;
import org.myweb.flowmat.domain.production.domain.entity.ProductionRunEquipmentTime;
import org.myweb.flowmat.domain.production.domain.entity.ProductionRunSetup;
import org.myweb.flowmat.domain.production.repository.ProductionRunEquipmentTimeRepository;
import org.myweb.flowmat.domain.production.repository.ProductionRunSetupRepository;
import org.myweb.flowmat.domain.production.repository.ProductionRunRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * RunUnitCostQuery from the run's input cost, labor cost and equipment cost (running and setup time at the rate recorded with
 * each, ADR-078), the same figures the run's own cost screens show.
 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class RunUnitCostQueryImpl implements RunUnitCostQuery {
    private static final int SCALE = 4;

    private final ProductionRunRepository runs;
    private final RunCostService material;
    private final RunLaborCostService labor;
    private final ProductionRunEquipmentTimeRepository equipmentTimes;
    private final ProductionRunSetupRepository setups;

    @Override
    public Map<String, RunUnitCost> unitCosts(String projectId, Collection<String> productionRunIds) {
        Map<String, RunUnitCost> found = new LinkedHashMap<>();
        for (String id : productionRunIds.stream().distinct().toList()) {
            ProductionRun run = runs.findByProductionRunIdAndDeletedYn(id, "N").orElse(null);
            if (run == null || !projectId.equals(run.getProjectId()) || !run.affectsPhysicalState()) {
                continue;
            }
            RunCostResponse inputs = material.costOf(run);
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
            BigDecimal perUnit = inputs.costComplete() && worked.complete() && machineKnown && output != null && output.signum() > 0
                ? inputs.materialCost().add(worked.cost()).add(equipment).divide(output, SCALE, RoundingMode.HALF_UP) : null;
            found.put(id, new RunUnitCost(id, run.getTargetItemId(), inputs.materialCost(), worked.cost(), equipment, output,
                perUnit));
        }
        return found;
    }
}
