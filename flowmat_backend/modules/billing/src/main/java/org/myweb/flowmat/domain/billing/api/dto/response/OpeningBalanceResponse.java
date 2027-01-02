package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;

/** An opening balance that was entered (ADR-126); invoiceId is the sales or purchase invoice it is kept as. */
public record OpeningBalanceResponse(String invoiceId, String number, String partnerId, String partnerName, LocalDate date,
                                     LocalDate dueDate, BigDecimal amount, BigDecimal balance, String reference, String note,
                                     boolean cancelled, String cancelReason) {
}
