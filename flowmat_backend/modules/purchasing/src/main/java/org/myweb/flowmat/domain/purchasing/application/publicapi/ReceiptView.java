package org.myweb.flowmat.domain.purchasing.application.publicapi;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

/**
 * Stock received on a purchase order line, for the purchase invoices that bill it (docs/architecture/adr/ADR-058-purchase-invoices.md).
 *
 * @param supplierName  the name the purchase order keeps (ADR-052 decision 6)
 * @param supplierId    the supplier's partner id the purchase order keeps; null when it keeps only the name (PO20a)
 * @param unitPrice     the order line's price; null when the line has none
 * @param returnedOnLine what went back to the supplier on the same line so far, all receipts of it together
 * @param replacementOnLine how much of that was sent back to be replaced on the line
 */
public record ReceiptView(String receiptId, String purchaseOrderId, String orderNumber, String supplierName, String lineId, int lineNo,
                          String itemId, String itemCode, String itemName, String unitCode, BigDecimal quantity, BigDecimal unitPrice,
                          String lotNo, OffsetDateTime receivedAt, BigDecimal returnedOnLine, String supplierId,
                          BigDecimal replacementOnLine) {

    /** Received on an order from this supplier ({@link OrderSupplier}). */
    public boolean isFrom(String partnerId, String partnerName) {
        return OrderSupplier.isFrom(supplierId, supplierName, partnerId, partnerName);
    }
}
