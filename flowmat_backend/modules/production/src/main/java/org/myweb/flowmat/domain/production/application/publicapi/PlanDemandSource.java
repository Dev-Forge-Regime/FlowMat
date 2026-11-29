package org.myweb.flowmat.domain.production.application.publicapi;

import java.time.LocalDate;
import java.util.Optional;

/**
 * Where a demand a plan is confirmed for comes from, such as a sales order line (docs/architecture/adr/ADR-055-order-to-plan.md
 * decision 3). The module that holds the demand implements it, so production checks a demand without depending on that module.
 */
public interface PlanDemandSource {

    /** The demand type this source answers, as work orders keep it: {@code sales_order_line}. */
    String type();

    /** The demand if a plan can be confirmed for it: it is in the project and still open. Empty otherwise. */
    Optional<PlanDemand> find(String projectId, String demandId);

    /** What production needs to know of a demand: the item it asks for, how to name it on the work order, and by when. */
    record PlanDemand(String demandId, String itemId, String label, LocalDate dueDate) {
    }
}
