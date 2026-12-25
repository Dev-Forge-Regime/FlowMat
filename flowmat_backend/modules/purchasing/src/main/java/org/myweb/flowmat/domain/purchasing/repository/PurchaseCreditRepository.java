package org.myweb.flowmat.domain.purchasing.repository;

import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseCredit;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PurchaseCreditRepository extends JpaRepository<PurchaseCredit, String> {
    List<PurchaseCredit> findAllByPurchaseOrderIdIn(Collection<String> purchaseOrderIds);

    /** Every one of the project, in one joined read without order ids. */
    @Query("select x from PurchaseCredit x, PurchaseOrder o where o.purchaseOrderId = x.purchaseOrderId and o.projectId = :projectId")
    List<PurchaseCredit> findAllOfProject(@Param("projectId") String projectId);
}
