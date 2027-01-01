package org.myweb.flowmat.domain.sales.api.dto.request;

import java.math.BigDecimal;
import java.util.List;

/**
 * What to buy for a sales order (docs/architecture/adr/ADR-115-purchase-from-order.md).
 *
 * @param requestId the same id for a repeat of this request, so a lost answer does not buy twice
 * @param seen      the {@code bought} of the answer this was decided on; refused when someone has bought for the order since
 */
public record OrderPurchaseRequest(String requestId, Integer seen, List<Line> lines) {

    /** {@code quantity} is in the item's stock unit; it may differ from what is short. */
    public record Line(String itemId, String supplierId, BigDecimal quantity) {
    }
}
