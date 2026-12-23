package org.myweb.flowmat.domain.production.application.publicapi;

import java.util.Collection;

/**
 * Cancels work orders for the context whose demands they were made for (docs/architecture/adr/ADR-055-order-to-plan.md
 * decision 7). Production's own cancel decides: who may, from which state, and what goes back to stock.
 */
public interface WorkOrderCancellation {

    /**
     * Cancels the chosen work orders in the caller's transaction, all of them or none. One that is not of the project or was
     * not made for one of these demands is refused (400); so is one production does not cancel in its state now.
     */
    void cancelForDemands(String projectId, String demandType, Collection<String> demandIds, Collection<String> workOrderIds);
}
