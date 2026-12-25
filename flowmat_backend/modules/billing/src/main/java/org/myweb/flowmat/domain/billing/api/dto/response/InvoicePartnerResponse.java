package org.myweb.flowmat.domain.billing.api.dto.response;

/** A partner with any invoice, cancelled ones included, by the name on the newest of them. */
public record InvoicePartnerResponse(String partnerId, String partnerName) {
}
