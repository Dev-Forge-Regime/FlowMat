package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

/** A credit note and the returns it takes off its invoice (ADR-070); amounts are whole won and positive. */
public record CreditNoteResponse(String creditNoteId, String projectId, String creditNumber, String status, String invoiceId,
                                 String invoiceNumber, LocalDate issueDate, String partnerId, String partnerName, String taxType,
                                 BigDecimal supplyAmount, BigDecimal taxAmount, BigDecimal totalAmount, String reason, List<Line> lines,
                                 String createdBy, OffsetDateTime createdAt, String cancelledBy, OffsetDateTime cancelledAt,
                                 String cancelReason, String kind) {
    /** kind: `return` for goods that came back (ADR-070), `allowance` for a price reduction (ADR-094), whose lines name no return. */

    public record Line(String lineId, int lineNo, String returnId, String returnNumber, String itemCode, String itemName,
                       String unitCode, BigDecimal quantity, BigDecimal unitPrice, BigDecimal supplyAmount) {
    }
}
