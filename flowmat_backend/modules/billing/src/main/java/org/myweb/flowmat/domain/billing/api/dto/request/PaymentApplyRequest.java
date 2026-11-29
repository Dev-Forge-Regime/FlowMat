package org.myweb.flowmat.domain.billing.api.dto.request;

import java.util.List;

/**
 * Puts what is left of a payment on invoices (ADR-057 decision 3).
 *
 * @param allocations null fills the invoices that fall due first
 * @param requestId   sent again, it changes nothing more
 */
public record PaymentApplyRequest(List<AllocationRequest> allocations, String requestId) {
}
