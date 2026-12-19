package org.myweb.flowmat.domain.purchasing.application.publicapi;

import java.util.Collection;
import java.util.List;

/** Return credits on purchase orders, for offset payments (docs/architecture/adr/ADR-068-return-credit-offset.md). No access check. */
public interface PurchaseCreditQuery {

    /**
     * Every credit on the project's purchase orders from this supplier ({@link OrderSupplier}): by its partner id, or by its
     * name now on an older order that keeps only a name; oldest first.
     */
    List<CreditView> creditsFrom(String projectId, String supplierId, String supplierName);

    /** These credits, by return id, when they are on the project's purchase orders; others are left out. */
    List<CreditView> find(String projectId, Collection<String> returnIds);
}
