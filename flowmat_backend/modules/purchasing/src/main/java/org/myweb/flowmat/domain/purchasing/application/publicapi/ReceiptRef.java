package org.myweb.flowmat.domain.purchasing.application.publicapi;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

/** What adding receipts up needs of one, without its item, lot or returns; read for every receipt of a project at once. */
public record ReceiptRef(String receiptId, String supplierId, String supplierName, BigDecimal quantity, BigDecimal unitPrice,
                         OffsetDateTime receivedAt) {
}
