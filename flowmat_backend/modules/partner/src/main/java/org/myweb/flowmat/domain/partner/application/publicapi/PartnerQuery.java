package org.myweb.flowmat.domain.partner.application.publicapi;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Partners for the modules that keep a partner's id (sales, billing, purchasing; docs/architecture/adr/ADR-051-partner.md
 * decision 5). No access check; callers check access to the project.
 */
public interface PartnerQuery {

    /** The partner with this id in this project; empty when there is none, or it belongs to another project. */
    Optional<PartnerView> find(String projectId, String partnerId);

    /** The partner with this id, in whichever project it is; for a caller that learns the project from it. */
    Optional<PartnerView> findById(String partnerId);

    /** All of a project's partners, switched-off ones too, in no particular order. */
    List<PartnerView> list(String projectId);

    /** The partner's details an invoice shows, in this project; empty when there is none (ADR-056). */
    Optional<PartnerBilling> billingDetails(String projectId, String partnerId);

    /** The customer's credit limit in whole won, in this project; empty when it has none or there is no such partner (ADR-071). */
    Optional<BigDecimal> creditLimit(String projectId, String partnerId);

    /** Days from an invoice to its due date, by partner id; a partner with no terms is left out. */
    Map<String, Integer> paymentTermsDays(String projectId);

    /** The project's partner with this name, ignoring case as names are unique. */
    Optional<PartnerView> findByName(String projectId, String name);

    /** What each of a project's partners is called by, switched-off ones too, in no particular order. */
    List<PartnerKey> keys(String projectId);
}
