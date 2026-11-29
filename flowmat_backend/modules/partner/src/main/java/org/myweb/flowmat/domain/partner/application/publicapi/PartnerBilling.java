package org.myweb.flowmat.domain.partner.application.publicapi;

/**
 * What an invoice needs of a partner (docs/architecture/adr/ADR-056-sales-invoices.md decisions 5-6): its registered details as
 * a tax invoice shows them, and its payment terms. The business number is shown as 123-45-67890.
 */
public record PartnerBilling(String partnerId, String partnerName, boolean customer, boolean active, String businessNumber,
                             String representative, String address, String email, Integer paymentTermsDays) {
}
