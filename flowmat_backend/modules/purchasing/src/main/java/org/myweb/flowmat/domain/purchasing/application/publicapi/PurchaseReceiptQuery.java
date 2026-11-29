package org.myweb.flowmat.domain.purchasing.application.publicapi;

import java.util.Collection;
import java.util.List;

/** Receipts on purchase orders, for purchase invoices (docs/architecture/adr/ADR-058-purchase-invoices.md). No access check; callers check. */
public interface PurchaseReceiptQuery {

    /** Every receipt on the project's purchase orders whose supplier name is this one, ignoring case, oldest first. */
    List<ReceiptView> receivedFrom(String projectId, String supplierName);

    /** These receipts, in whichever order, when they are on the project's purchase orders; others are left out. */
    List<ReceiptView> find(String projectId, Collection<String> receiptIds);
}
