package org.myweb.flowmat.domain.sales.application.publicapi;

/**
 * A module that refuses a return's cancel while it holds something made from it, such as billing's credit notes
 * (docs/architecture/adr/ADR-070-sales-credit-notes.md decision 6). Sales asks each before it cancels, so it does not depend on them.
 */
public interface ReturnCancelGuard {

    /** Throws a 409 business exception when the return must not be cancelled; returns otherwise. */
    void checkCancel(String projectId, String returnId);
}
