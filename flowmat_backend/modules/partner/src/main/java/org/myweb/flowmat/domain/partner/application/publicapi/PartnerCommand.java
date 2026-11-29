package org.myweb.flowmat.domain.partner.application.publicapi;

/**
 * What purchasing may change on a partner from its own supplier list (docs/architecture/adr/ADR-052-supplier-is-partner.md
 * decisions 4-5). Each checks write access to the project and keeps partner names unique.
 */
public interface PartnerCommand {

    /**
     * A supplier named so: a new partner with the supplier role only, or the supplier role switched on for the partner already
     * named so. Refused (409) when that partner is already a supplier or is switched off.
     */
    PartnerView addSupplier(String projectId, String name);

    /**
     * Renames a supplier and switches it on or off. Off means no more buying from it: a partner that is also a customer loses only
     * the supplier role, any other is switched off. On gives it the supplier role and switches it on. Nothing changes, and the
     * version stays, when the name and the state are already so. Refused (409) when the partner is no longer at the version the
     * caller read.
     */
    PartnerView changeSupplier(String projectId, String partnerId, long expectedVersion, String name, boolean active);
}
