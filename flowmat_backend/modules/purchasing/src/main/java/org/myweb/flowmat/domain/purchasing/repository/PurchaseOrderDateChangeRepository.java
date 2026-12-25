package org.myweb.flowmat.domain.purchasing.repository;

import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrderDateChange;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PurchaseOrderDateChangeRepository extends JpaRepository<PurchaseOrderDateChange, String> {
    List<PurchaseOrderDateChange> findAllByPurchaseOrderIdIn(Collection<String> purchaseOrderIds);

    /** Every one of the project, in one joined read without order ids. */
    @Query("select x from PurchaseOrderDateChange x, PurchaseOrder o where o.purchaseOrderId = x.purchaseOrderId and o.projectId = :projectId")
    List<PurchaseOrderDateChange> findAllOfProject(@Param("projectId") String projectId);
}
