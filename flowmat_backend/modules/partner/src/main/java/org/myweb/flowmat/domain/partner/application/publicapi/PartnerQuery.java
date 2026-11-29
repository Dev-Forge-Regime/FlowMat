package org.myweb.flowmat.domain.partner.application.publicapi;

import java.util.Optional;

/**
 * Partners for the modules that keep a partner's id (sales, billing, purchasing; docs/architecture/adr/ADR-051-partner.md
 * decision 5). No access check; callers check access to the project.
 */
public interface PartnerQuery {

    /** The partner with this id in this project; empty when there is none, or it belongs to another project. */
    Optional<PartnerView> find(String projectId, String partnerId);
}
