package org.myweb.flowmat.domain.purchasing.application.publicapi;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

/**
 * What a supplier credited for a return on a purchase order (ADR-027 decision 19, PO52), for the offset payments that use it
 * (docs/architecture/adr/ADR-068-return-credit-offset.md).
 *
 * @param supplierName the name the purchase order keeps (ADR-052 decision 6)
 * @param amount       the credit that stands now, after its latest change; null when it was withdrawn
 */
public record CreditView(String returnId, String purchaseOrderId, String orderNumber, String supplierName, String itemId,
                         String lotNo, BigDecimal returnedQuantity, BigDecimal amount, String creditNote, OffsetDateTime creditedAt) {
}
