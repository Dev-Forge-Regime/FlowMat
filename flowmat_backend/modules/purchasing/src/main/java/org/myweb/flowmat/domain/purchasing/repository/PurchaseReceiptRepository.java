package org.myweb.flowmat.domain.purchasing.repository;

import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseReceipt;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PurchaseReceiptRepository extends JpaRepository<PurchaseReceipt, String> {
    List<PurchaseReceipt> findAllByPurchaseOrderIdInOrderByReceivedAtAscReceiptIdAsc(Collection<String> purchaseOrderIds);

    List<PurchaseReceipt> findAllByPurchaseOrderIdAndRequestId(String purchaseOrderId, UUID requestId);

    boolean existsByPurchaseOrderId(String purchaseOrderId);

    /** One joined read, so that no list of order ids is sent: a project's orders can outnumber what one statement takes. */
    @Query("""
        select new org.myweb.flowmat.domain.purchasing.repository.ReceiptRow(
            r.receiptId, o.supplierId, o.supplierName, r.quantity, l.unitPrice, r.receivedAt, l.lineId, o.status, l.quantity,
            l.receivedQuantity, l.replacementQuantity, o.endedAt)
        from PurchaseReceipt r, PurchaseOrder o, PurchaseOrderLine l
        where o.purchaseOrderId = r.purchaseOrderId and l.lineId = r.lineId and o.projectId = :projectId
        order by r.receivedAt, r.receiptId
        """)
    List<ReceiptRow> findRowsByProjectId(@Param("projectId") String projectId);

    /** Every one of the project, in one joined read without order ids. */
    @Query("select x from PurchaseReceipt x, PurchaseOrder o where o.purchaseOrderId = x.purchaseOrderId and o.projectId = :projectId")
    List<PurchaseReceipt> findAllOfProject(@Param("projectId") String projectId);
}
