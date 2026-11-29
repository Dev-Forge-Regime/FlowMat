package org.myweb.flowmat.domain.billing.api.dto.request;

/** Why a payment is cancelled; what it paid is owed again (ADR-057 decision 6). */
public record PaymentCancelRequest(String reason) {
}
