package org.myweb.flowmat.domain.sales.api.dto.request;

/** Why held stock is given back; kept on the release movement (ADR-066 decision 4). */
public record SalesReservationReleaseRequest(String reason) {
}
