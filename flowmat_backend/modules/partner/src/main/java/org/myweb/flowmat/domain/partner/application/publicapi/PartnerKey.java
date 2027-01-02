package org.myweb.flowmat.domain.partner.application.publicapi;

/** What a line of a sheet may name a partner by (docs/architecture/adr/ADR-126-opening-balances.md decision 4); the business number in digits. */
public record PartnerKey(String partnerId, String partnerName, String partnerCode, String businessNumber, boolean customer, boolean supplier) {
}
