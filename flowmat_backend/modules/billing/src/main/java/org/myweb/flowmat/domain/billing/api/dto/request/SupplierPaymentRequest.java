package org.myweb.flowmat.domain.billing.api.dto.request;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * Money paid to one supplier, or settled without money (ADR-058 decision 5).
 *
 * @param method      bank_transfer, cash, card, bill, offset or other
 * @param allocations null puts it on the supplier's invoices that fall due first; an empty list puts it on none
 */
public record SupplierPaymentRequest(String projectId, String partnerId, LocalDate paidOn, BigDecimal amount, String method,
                                     String reference, String note, List<AllocationRequest> allocations, String requestId) {
}
