package org.myweb.flowmat.domain.purchasing.application.publicapi;

import java.time.OffsetDateTime;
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

    /**
     * {@link #refs} as it stood just before {@code end} (ADR-101, as of a day): only what was received by then, with what had
     * gone back, been credited and been closed by then deciding what holds nothing.
     */
    List<ReceiptRef> refsBefore(String projectId, OffsetDateTime end);
    /** {@link #find} with what had gone back on each line just before {@code end}. */
    List<ReceiptView> findBefore(String projectId, Collection<String> receiptIds, OffsetDateTime end);
}
