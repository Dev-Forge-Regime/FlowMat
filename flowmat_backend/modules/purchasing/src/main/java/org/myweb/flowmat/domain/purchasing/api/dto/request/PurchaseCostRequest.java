package org.myweb.flowmat.domain.purchasing.api.dto.request;

import java.math.BigDecimal;
import java.util.List;

/**
 * A cost of bought goods to record (docs/architecture/adr/ADR-117-purchase-extra-costs.md).
 *
 * @param requestId  the same id for a repeat of this request, so a lost answer does not record it twice
 * @param kind       freight, duty, customs, insurance or other
 * @param incurredOn a date like 2041-09-10
 * @param amount     in whole won, before tax
 * @param basis      value (received quantity times the order's price) or quantity
 * @param receiptIds the receipts that bear it
 */
public record PurchaseCostRequest(String projectId, String requestId, String kind, String vendorName, String incurredOn, BigDecimal amount,
                                  String basis, String note, List<String> receiptIds) {
}
