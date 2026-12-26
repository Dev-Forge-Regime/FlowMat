package org.myweb.flowmat.domain.purchasing.repository;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

/** A receipt with what its order and line say, as one joined read gives it. */
public record ReceiptRow(String receiptId, String supplierId, String supplierName, BigDecimal quantity, BigDecimal unitPrice,
                         OffsetDateTime receivedAt, String lineId, String orderStatus, BigDecimal ordered, BigDecimal received,
                         BigDecimal replacement, OffsetDateTime endedAt) {
}
