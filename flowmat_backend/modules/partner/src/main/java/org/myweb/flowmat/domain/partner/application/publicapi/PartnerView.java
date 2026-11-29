package org.myweb.flowmat.domain.partner.application.publicapi;

/** What another module may know of a partner: who it is and whether it can be chosen for a new document. */
public record PartnerView(String partnerId, String projectId, String partnerName, boolean customer, boolean supplier,
                          boolean active) {
}
