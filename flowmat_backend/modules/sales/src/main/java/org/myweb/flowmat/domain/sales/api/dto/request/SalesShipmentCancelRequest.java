package org.myweb.flowmat.domain.sales.api.dto.request;

/** Why a shipment is cancelled; its stock comes back (ADR-054 decision 6). */
public record SalesShipmentCancelRequest(String reason) {
}
