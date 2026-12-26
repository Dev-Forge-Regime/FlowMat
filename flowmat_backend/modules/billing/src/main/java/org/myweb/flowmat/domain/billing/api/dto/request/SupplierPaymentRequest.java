package org.myweb.flowmat.domain.billing.api.dto.request;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * Money paid to one supplier, or settled without money (ADR-058 decision 5).
 *
 * @param method      bank_transfer, cash, card, bill, offset or other
 * @param allocations null puts it on the supplier's invoices that fall due first; an empty list puts it on none
 * @param credits     for an offset, the supplier's return credits it uses, adding up to the amount (ADR-068); none for other methods
 * @param confirmSeparate true when a credit used is another return than a supplier credit note on its order and item (ADR-107)
 */
public record SupplierPaymentRequest(String projectId, String partnerId, LocalDate paidOn, BigDecimal amount, String method,
                                     String reference, String note, List<AllocationRequest> allocations, String requestId,
                                     List<CreditUseRequest> credits, Boolean confirmSeparate) {
}
