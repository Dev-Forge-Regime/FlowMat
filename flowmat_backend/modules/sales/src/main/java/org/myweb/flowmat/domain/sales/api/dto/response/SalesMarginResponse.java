package org.myweb.flowmat.domain.sales.api.dto.response;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.math.BigDecimal;
import java.util.List;

/**
 * What one sales order earned on what it shipped (docs/architecture/adr/ADR-077-sales-margins.md), in whole won before tax.
 * cost is the known part; costComplete is false when some shipped quantity has no cost, and then margin is too.
 */
public record SalesMarginResponse(String salesOrderId, String orderNumber, String partnerName, String status, BigDecimal revenue,
                                  BigDecimal cost, BigDecimal margin, boolean costComplete, List<Line> lines) {

    /**
     * One order line. basis is production (from the runs that made the LOTs shipped), unit_cost (the item's price on the ship
     * day), mixed (both) or unknown (no cost for any of it). unknownCostLots are the LOT numbers that left some of it without a
     * cost: for a made LOT the input LOTs at the bottom of the chain, else the shipped LOT; left out when there are none.
     * extraCost is the freight, duty and the like of the bought LOTs shipped, in cost already; extraCostLeftOut is true when some of
     * it was shipped without a LOT and the item bears such a cost, so none could be told (ADR-117).
     */
    public record Line(String orderLineId, int lineNo, String itemCode, String itemName, String unitCode, BigDecimal quantity,
                       BigDecimal revenue, BigDecimal cost, boolean costComplete, String basis,
                       @JsonInclude(JsonInclude.Include.NON_EMPTY) List<String> unknownCostLots, BigDecimal extraCost, boolean extraCostLeftOut) {
    }
}
