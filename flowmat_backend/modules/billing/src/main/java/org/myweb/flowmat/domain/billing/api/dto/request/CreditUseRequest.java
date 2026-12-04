package org.myweb.flowmat.domain.billing.api.dto.request;

import java.math.BigDecimal;

/** How much of one return credit an offset payment uses, in whole won (ADR-068 decision 2). */
public record CreditUseRequest(String returnId, BigDecimal amount) {
}
