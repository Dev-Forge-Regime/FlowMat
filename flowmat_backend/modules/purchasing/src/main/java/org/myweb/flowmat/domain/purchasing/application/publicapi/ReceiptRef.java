package org.myweb.flowmat.domain.purchasing.application.publicapi;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

/**
 * What adding receipts up needs of one, without its item or lot; read for every receipt of a project at once.
 *
 * @param nothingHeld everything received on its order line went back to the supplier, no replacement is still to come and no
 *                    supplier credit above 0 was recorded, so no invoice is waited for on it (ADR-106 decision 1)
 */
public record ReceiptRef(String receiptId, String supplierId, String supplierName, BigDecimal quantity, BigDecimal unitPrice,
                         OffsetDateTime receivedAt, String lineId, boolean nothingHeld) {
}
