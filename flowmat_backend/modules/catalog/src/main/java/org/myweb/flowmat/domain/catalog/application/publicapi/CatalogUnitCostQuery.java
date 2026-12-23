package org.myweb.flowmat.domain.catalog.application.publicapi;

import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.Map;

/** Internal catalog reads; callers enforce project access before requesting a price. */
public interface CatalogUnitCostQuery {
    /**
     * Prices of the requested project's items, including deleted items still used by historical records.
     * Null basisAt means current prices. A historical price before the first recorded change or without history
     * is ESTIMATED. A recorded unknown price stays unknown. Foreign/missing items are excluded.
     */
    Map<String, CatalogUnitCostView> findUnitCostsAt(String projectId, Collection<String> itemIds, OffsetDateTime basisAt);

    /**
     * The items' prices and history read once, answering as {@link #findUnitCostsAt} does at any time. For one calculation
     * that prices at many times (the runs behind a sales margin); not to be kept beyond it. Checks that the signed-in user may
     * read the project.
     */
    default Prices prices(String projectId, Collection<String> itemIds) {
        return (ids, basisAt) -> findUnitCostsAt(projectId, ids, basisAt);
    }

    /** Prices against one reading; ids not among those read are left out. */
    @FunctionalInterface
    interface Prices {
        Map<String, CatalogUnitCostView> at(Collection<String> itemIds, OffsetDateTime basisAt);
    }
}
