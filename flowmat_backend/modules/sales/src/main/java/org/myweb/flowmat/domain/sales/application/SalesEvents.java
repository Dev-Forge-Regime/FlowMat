package org.myweb.flowmat.domain.sales.application;

/** The event types sales writes to the outbox (docs/architecture/adr/ADR-080-outbox-events.md). */
public final class SalesEvents {
    /** A quote became an order; v1 payload in ADR-080 decision 6. */
    public static final String ORDER_CONFIRMED = "erp.sales.order.confirmed";

    private SalesEvents() {
    }
}
