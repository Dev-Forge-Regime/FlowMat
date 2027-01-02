package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

/**
 * A recorded purchase invoice with its receipts (ADR-058); the business number shown as 123-45-67890. paidAmount is what live
 * payments put on it, creditedAmount what recorded credit notes took off it (ADR-107), and balance what is left to pay, 0 once it is
 * cancelled. An opening one is what was owed before the company moved in (ADR-126) and has no lines.
 */
public record PurchaseInvoiceResponse(String invoiceId, String projectId, String invoiceNumber, String status, String taxType,
                                      LocalDate issueDate, LocalDate dueDate, String partnerId, String partnerName,
                                      String partnerBusinessNumber, String supplierInvoiceNumber, BigDecimal supplyAmount,
                                      BigDecimal taxAmount, BigDecimal totalAmount, BigDecimal paidAmount, BigDecimal balance,
                                      String note, List<Line> lines, String createdBy, OffsetDateTime createdAt, String cancelledBy,
                                      OffsetDateTime cancelledAt, String cancelReason, BigDecimal creditedAmount,
                                      boolean opening) {

    public record Line(String lineId, int lineNo, String receiptId, String purchaseOrderId, String orderNumber, String itemCode,
                       String itemName, String unitCode, BigDecimal quantity, BigDecimal unitPrice, BigDecimal supplyAmount) {
    }
}
