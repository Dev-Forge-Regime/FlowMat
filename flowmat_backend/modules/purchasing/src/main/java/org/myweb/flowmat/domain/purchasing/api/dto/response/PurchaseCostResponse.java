package org.myweb.flowmat.domain.purchasing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

/** A cost of bought goods and how it was split, in whole won before tax (docs/architecture/adr/ADR-117-purchase-extra-costs.md). */
public record PurchaseCostResponse(String costId, String costNumber, String kind, String vendorName, LocalDate incurredOn, BigDecimal amount,
                                   String basis, String note, String status, String createdBy, OffsetDateTime createdAt, String cancelledBy,
                                   OffsetDateTime cancelledAt, String cancelReason, List<Share> shares) {

    /** {@code lotNo} is null on stock without a LOT: such a share is in no order's profit. */
    public record Share(String receiptId, String orderNumber, String itemId, String itemCode, String lotNo, BigDecimal quantity,
                        BigDecimal amount) {
    }
}
