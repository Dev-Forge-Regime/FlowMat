package org.myweb.flowmat.domain.purchasing.repository;

import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseCost;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PurchaseCostRepository extends JpaRepository<PurchaseCost, String> {
    long countByProjectId(String projectId);

    Optional<PurchaseCost> findByProjectIdAndRequestId(String projectId, String requestId);

    /** The costs split over any receipt of the purchase order, the newest first. */
    @Query("""
        select c from PurchaseCost c where c.costId in (
            select s.costId from PurchaseCostShare s, PurchaseReceipt r
            where r.receiptId = s.receiptId and r.purchaseOrderId = :purchaseOrderId)
        order by c.createdAt desc, c.costId
        """)
    List<PurchaseCost> findOfPurchaseOrder(@Param("purchaseOrderId") String purchaseOrderId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select c from PurchaseCost c where c.costId = :id")
    Optional<PurchaseCost> findForUpdate(@Param("id") String costId);

    /** Holds a lock on a key until the transaction ends; a project's costs are numbered one at a time. */
    @Query(value = "select 1 from pg_advisory_xact_lock(hashtext(:key))", nativeQuery = true)
    Integer lockKey(@Param("key") String key);
}
