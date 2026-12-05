package org.myweb.flowmat.domain.sales.api.dto.response;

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
     * day), mixed (both) or unknown (no cost for any of it).
     */
    public record Line(String orderLineId, int lineNo, String itemCode, String itemName, String unitCode, BigDecimal quantity,
                       BigDecimal revenue, BigDecimal cost, boolean costComplete, String basis) {
    }
}
