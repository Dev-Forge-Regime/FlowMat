package org.myweb.flowmat.domain.billing.api.dto.request;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * Money received from one customer (ADR-057 decisions 1-3).
 *
 * @param amount      whole won, more than 0
 * @param method      bank_transfer, cash, card, bill or other
 * @param reference   the payer's name or the bank memo, as the statement shows it
 * @param allocations null puts the money on the customer's invoices that fall due first; an empty list puts it on none
 * @param requestId   the screen's id for this request; sent again, it answers the payment it already recorded
 */
public record CustomerPaymentRequest(String projectId, String partnerId, LocalDate receivedOn, BigDecimal amount, String method,
                                     String reference, String note, List<AllocationRequest> allocations, String requestId) {
}
