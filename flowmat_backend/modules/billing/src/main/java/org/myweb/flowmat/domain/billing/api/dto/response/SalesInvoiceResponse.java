package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

/** A sales invoice with both sides' details as issued and its lines (ADR-056); business numbers shown as 123-45-67890. */
public record SalesInvoiceResponse(String invoiceId, String projectId, String invoiceNumber, String status, String taxType,
                                   LocalDate issueDate, LocalDate dueDate, String partnerId, String partnerName,
                                   String partnerBusinessNumber, String partnerRepresentative, String partnerAddress,
                                   String companyName, String companyBusinessNumber, String companyRepresentative,
                                   String companyAddress, BigDecimal supplyAmount, BigDecimal taxAmount, BigDecimal totalAmount,
                                   String note, List<Line> lines, String createdBy, OffsetDateTime createdAt, String cancelledBy,
                                   OffsetDateTime cancelledAt, String cancelReason) {

    public record Line(String lineId, int lineNo, String shipmentId, String shipmentNumber, String itemCode, String itemName,
                       String unitCode, BigDecimal quantity, BigDecimal unitPrice, BigDecimal supplyAmount) {
    }
}
