package org.myweb.flowmat.domain.billing.api.dto.request;

/** Why an invoice is cancelled; its shipments can be invoiced again (ADR-056 decision 7). */
public record InvoiceCancelRequest(String reason) {
}
