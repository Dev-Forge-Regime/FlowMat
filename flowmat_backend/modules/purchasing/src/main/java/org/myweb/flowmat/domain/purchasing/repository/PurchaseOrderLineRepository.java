package org.myweb.flowmat.domain.purchasing.repository;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrderLine;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PurchaseOrderLineRepository extends JpaRepository<PurchaseOrderLine, String> {
    List<PurchaseOrderLine> findAllByPurchaseOrderIdOrderByLineNoAsc(String purchaseOrderId);

    List<PurchaseOrderLine> findAllByPurchaseOrderIdInOrderByLineNoAsc(Collection<String> purchaseOrderIds);

    /** Every one of the project, in one joined read without order ids. */
    @Query("select x from PurchaseOrderLine x, PurchaseOrder o where o.purchaseOrderId = x.purchaseOrderId and o.projectId = :projectId")
    List<PurchaseOrderLine> findAllOfProject(@Param("projectId") String projectId);

    @Query("""
        select distinct l.itemId from PurchaseOrderLine l, PurchaseOrder o
        where o.purchaseOrderId = l.purchaseOrderId and o.projectId = :projectId and o.status in :statuses
          and o.orderedAt is not null and l.unitPrice is not null
        """)
    List<String> findPricedItemIds(@Param("projectId") String projectId, @Param("statuses") Collection<String> statuses);

    /** The item's prices on orders in these statuses, the last placed first. */
    @Query("""
        select o.orderedAt as orderedAt, o.supplierName as supplierName, o.orderNumber as orderNumber, l.unitPrice as unitPrice
        from PurchaseOrderLine l, PurchaseOrder o
        where o.purchaseOrderId = l.purchaseOrderId and o.projectId = :projectId and l.itemId = :itemId and o.status in :statuses
          and o.orderedAt is not null and l.unitPrice is not null
        order by o.orderedAt desc, o.createdAt desc, o.purchaseOrderId desc, l.lineNo
        """)
    List<PlacedPrice> findPrices(@Param("projectId") String projectId, @Param("itemId") String itemId,
                                 @Param("statuses") Collection<String> statuses);

    interface PlacedPrice {
        OffsetDateTime getOrderedAt();
        String getSupplierName();
        String getOrderNumber();
        BigDecimal getUnitPrice();
    }
}
