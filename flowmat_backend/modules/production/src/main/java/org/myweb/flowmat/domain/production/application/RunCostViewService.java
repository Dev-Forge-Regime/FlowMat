package org.myweb.flowmat.domain.production.application;

import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.production.api.dto.response.RunCostResponse;
import org.myweb.flowmat.domain.production.domain.entity.ProductionRun;
import org.myweb.flowmat.domain.production.repository.ProductionRunRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * A run's input cost as its reader may see it. The owner gets the figures the sales margin uses: a LOT another run made costs
 * that run's unit cost (docs/architecture/adr/ADR-077-sales-margins.md). That holds labor, so anyone else keeps item prices and
 * is told so (ADR-025).
 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class RunCostViewService {
    private final ProductionRunRepository runs;
    private final RunCostService material;
    private final RunUnitCostQueryImpl made;
    private final ProjectAccess access;

    public RunCostResponse cost(String productionRunId) {
        ProductionRun run = runs.findByProductionRunIdAndDeletedYn(productionRunId, "N")
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectReadAccess(run.getProjectId());
        if ("owner".equals(access.resolveCurrentUserRole(run.getProjectId()))) {
            return made.inputCost(run);
        }
        RunCostResponse priced = material.costOf(run);
        return made.tookMadeLots(run) ? priced.withMadeLotCosts("OWNER_ONLY") : priced;
    }
}
