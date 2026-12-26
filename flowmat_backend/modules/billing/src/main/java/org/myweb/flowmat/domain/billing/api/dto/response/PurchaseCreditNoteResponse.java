package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

/** A supplier's credit note (ADR-107); its amounts are what it takes off its invoice. */
public record PurchaseCreditNoteResponse(String creditNoteId, String projectId, String creditNumber, String status, String invoiceId,
                                         String invoiceNumber, LocalDate issueDate, String partnerId, String partnerName,
                                         String supplierCreditNumber, BigDecimal supplyAmount, BigDecimal taxAmount,
                                         BigDecimal totalAmount, String reason, boolean freesReceipts, List<Line> lines,
                                         List<Credit> credits, String createdBy, OffsetDateTime createdAt, String cancelledBy,
                                         OffsetDateTime cancelledAt, String cancelReason) {

    public record Line(String invoiceLineId, int lineNo, String orderNumber, String itemCode, String itemName,
                       BigDecimal supplyAmount) {
    }

    public record Credit(String returnId, String orderNumber, BigDecimal amount, boolean live) {
    }
}
