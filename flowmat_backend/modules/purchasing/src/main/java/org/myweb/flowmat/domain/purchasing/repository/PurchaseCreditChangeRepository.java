package org.myweb.flowmat.domain.purchasing.repository;

import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseCreditChange;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PurchaseCreditChangeRepository extends JpaRepository<PurchaseCreditChange, String> {
    List<PurchaseCreditChange> findAllByReturnIdOrderByChangedAtAscChangeIdAsc(String returnId);

    List<PurchaseCreditChange> findAllByPurchaseOrderIdIn(Collection<String> purchaseOrderIds);

    /** Every one of the project, oldest first, in one joined read without order ids. */
    @Query("select x from PurchaseCreditChange x, PurchaseOrder o where o.purchaseOrderId = x.purchaseOrderId and o.projectId = :projectId order by x.changedAt, x.changeId")
    List<PurchaseCreditChange> findAllOfProject(@Param("projectId") String projectId);
}
