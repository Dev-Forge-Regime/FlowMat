package org.myweb.flowmat.domain.billing.api.dto.request;

import java.math.BigDecimal;

/** Part of a payment put on one invoice, in whole won (ADR-057 decision 2). */
public record AllocationRequest(String invoiceId, BigDecimal amount) {
}
