package org.myweb.flowmat.domain.partner.application.publicapi;

import java.time.OffsetDateTime;

/**
 * What another module may know of a partner: who it is, how to reach it, and whether it can be chosen for a new document. The
 * version rises with every change, so a module that shows a partner in its own form can tell it changed meanwhile.
 */
public record PartnerView(String partnerId, String projectId, String partnerName, boolean customer, boolean supplier,
                          boolean active, String contactName, String phone, String email, long version, String createdBy,
                          OffsetDateTime createdAt, String updatedBy, OffsetDateTime updatedAt) {
}
