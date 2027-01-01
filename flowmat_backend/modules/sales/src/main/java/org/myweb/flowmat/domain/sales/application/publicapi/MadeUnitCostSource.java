package org.myweb.flowmat.domain.sales.application.publicapi;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.List;
import java.util.Map;

/**
 * What one unit made by a production run cost, for the margin of what was shipped (docs/architecture/adr/ADR-077-sales-margins.md).
 * The module that makes things implements it; with no implementation the cost of a made LOT is unknown. The amounts hold labor,
 * which is for the project owner only (ADR-025), so sales checks owner access before asking.
 */
public interface MadeUnitCostSource {

    /** By run id, for the project's actual runs that are not deleted; other ids are left out. */
    Map<String, MadeUnitCost> unitCosts(String projectId, Collection<String> productionRunIds);

    /**
     * {@code mainItemId} is the run's main product, the item {@code perUnit} is about; null when the run names none.
     * {@code perUnit} is null when it cannot be worked out, and {@code unknownInputLotNos} are then the input LOTs without a cost.
     */
    record MadeUnitCost(String mainItemId, BigDecimal perUnit, List<String> unknownInputLotNos) {

        /** Whether {@code perUnit} is about this item. A run that names no main product cannot say otherwise. */
        public boolean costs(String itemId) {
            return mainItemId == null || mainItemId.equals(itemId);
        }
    }
}
