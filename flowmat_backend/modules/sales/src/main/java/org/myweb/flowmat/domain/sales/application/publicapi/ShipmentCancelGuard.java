package org.myweb.flowmat.domain.sales.application.publicapi;

/**
 * A module that refuses a shipment's cancel while it holds something made from it, such as billing's invoices
 * (docs/architecture/adr/ADR-056-sales-invoices.md decision 8). Sales asks each before it cancels, so it does not depend on them.
 */
public interface ShipmentCancelGuard {

    /** Throws a 409 business exception when the shipment must not be cancelled; returns otherwise. */
    void checkCancel(String projectId, String shipmentId);
}
