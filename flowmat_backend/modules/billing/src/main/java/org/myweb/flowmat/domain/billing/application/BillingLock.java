package org.myweb.flowmat.domain.billing.application;

/**
 * The one lock a project's invoices and payments change under (ADR-057 decision 7): invoice numbers, invoiced shipments, payment
 * numbers and allocations, so two payments never fill the same balance twice.
 */
final class BillingLock {
    private BillingLock() {
    }

    static String of(String projectId) {
        return "sales-invoice|" + projectId;
    }
}
