package org.myweb.flowmat.domain.purchasing.application.publicapi;

import java.util.Collection;
import java.util.List;

/** Receipts on purchase orders, for purchase invoices (docs/architecture/adr/ADR-058-purchase-invoices.md). No access check; callers check. */
public interface PurchaseReceiptQuery {

    /**
     * Every receipt on the project's purchase orders from this supplier ({@link OrderSupplier}): by its partner id, or by its
     * name now on an older order that keeps only a name; oldest first.
     */
    List<ReceiptView> receivedFrom(String projectId, String supplierId, String supplierName);

    /** These receipts, in whichever order, when they are on the project's purchase orders; others are left out. */
    List<ReceiptView> find(String projectId, Collection<String> receiptIds);

    /** Every receipt of the project, the oldest first; {@link #find} tells the rest about the ones wanted. */
    List<ReceiptRef> refs(String projectId);
}
