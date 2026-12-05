package org.myweb.flowmat.domain.production.application.publicapi;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.Map;

/**
 * What one unit made by a run cost (docs/architecture/adr/ADR-077-sales-margins.md): its recorded inputs at their prices and its
 * worked time at its rates with the premiums, over its recorded output. Worked out when read. Labor amounts are for the project
 * owner only (ADR-025), so the caller checks owner access before asking.
 */
public interface RunUnitCostQuery {

    /**
     * By run id, for the project's actual runs that are not deleted; other ids are left out. {@code perUnit} is null when an input
     * or a worked record has no price, or the run recorded no output.
     */
    Map<String, RunUnitCost> unitCosts(String projectId, Collection<String> productionRunIds);

    record RunUnitCost(String productionRunId, BigDecimal materialCost, BigDecimal laborCost, BigDecimal outputQuantity,
                       BigDecimal perUnit) {
    }
}
