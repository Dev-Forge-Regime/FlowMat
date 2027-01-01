package org.myweb.flowmat.domain.purchasing.application.publicapi;

import java.util.Optional;

/**
 * The nonconformity report a purchase return names (docs/domain/purchasing.md PO42). The module that keeps the reports implements
 * it, so purchasing asks without depending on that module; with no implementation no report is found and returns name none.
 */
public interface ReturnNcrSource {

    /** The report if it belongs to the project. */
    Optional<ReturnNcr> findProjectNcr(String projectId, String nonconformityId);

    /**
     * Its number, its status (open, closed, cancelled), what is to happen to the product ({@code disposition}, e.g.
     * return_to_supplier) and the item and LOT it is about, null when none.
     */
    record ReturnNcr(String nonconformityId, String ncrNo, String status, String disposition, String itemId, String lotId) {
    }
}
