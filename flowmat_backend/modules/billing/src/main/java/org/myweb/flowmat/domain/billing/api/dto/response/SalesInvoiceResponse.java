package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

/**
 * A sales invoice with both sides' details as issued and its lines (ADR-056); business numbers shown as 123-45-67890. paidAmount is
 * what live payments put on it, creditedAmount what issued credit notes took off it (ADR-070), and balance what is left to pay,
 * 0 once it is cancelled (ADR-057 decision 4). An opening one is what the customer owed before the company moved in (ADR-126): it has
 * no lines, and openingReference is the old document's number.
 */
public record SalesInvoiceResponse(String invoiceId, String projectId, String invoiceNumber, String status, String taxType,
                                   LocalDate issueDate, LocalDate dueDate, String partnerId, String partnerName,
                                   String partnerBusinessNumber, String partnerRepresentative, String partnerAddress,
                                   String companyName, String companyBusinessNumber, String companyRepresentative,
                                   String companyAddress, BigDecimal supplyAmount, BigDecimal taxAmount, BigDecimal totalAmount,
                                   BigDecimal paidAmount, BigDecimal balance, String note, List<Line> lines, String createdBy,
                                   OffsetDateTime createdAt, String cancelledBy, OffsetDateTime cancelledAt, String cancelReason,
                                   BigDecimal creditedAmount, boolean opening, String openingReference) {

    public record Line(String lineId, int lineNo, String shipmentId, String shipmentNumber, String itemCode, String itemName,
                       String unitCode, BigDecimal quantity, BigDecimal unitPrice, BigDecimal supplyAmount,
                       String customerItemCode, String customerItemName) {
    }
}
