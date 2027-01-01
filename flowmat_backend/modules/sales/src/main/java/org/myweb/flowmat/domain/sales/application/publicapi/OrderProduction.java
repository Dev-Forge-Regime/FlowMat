package org.myweb.flowmat.domain.sales.application.publicapi;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * What is being made for sales order lines. The module that makes things implements it, so sales asks without depending on that
 * module (docs/architecture/domain-map.md §4) and runs without it: with no implementation nothing is made for any line.
 */
public interface OrderProduction {

    /** The project's work orders made for these order lines, deleted ones left out, by line id; a line with none is left out. */
    Map<String, List<LineWorkOrder>> findByOrderLines(String projectId, Collection<String> orderLineIds);

    /**
     * What these work orders of the project have made so far, by work order id: the output of their item that is not cancelled, in
     * the item's unit, and the LOTs it went into. A work order that has made nothing is left out.
     */
    Map<String, LineOutput> findOutputs(String projectId, Collection<String> workOrderIds);

    /**
     * Cancels the chosen work orders in the caller's transaction, all of them or none. One that is not of the project or was
     * not made for one of these order lines is refused (400); so is one that cannot be cancelled in its state now.
     */
    void cancelForOrderLines(String projectId, Collection<String> orderLineIds, Collection<String> workOrderIds);

    /** {@code cancellable}: it can be cancelled in its state now. */
    record LineWorkOrder(String workOrderId, String workOrderNumber, String workOrderStatus, boolean cancellable,
                         BigDecimal targetQuantity) {
    }

    /** {@code lotIds} are the LOTs the output went into, none when the item is not LOT-tracked. */
    record LineOutput(BigDecimal producedQuantity, Set<String> lotIds) {
        public LineOutput {
            lotIds = lotIds == null ? Set.of() : Set.copyOf(lotIds);
        }
    }
}
