package org.myweb.flowmat.domain.purchasing.repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseReturn;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PurchaseReturnRepository extends JpaRepository<PurchaseReturn, String> {
    List<PurchaseReturn> findAllByPurchaseOrderIdIn(Collection<String> purchaseOrderIds);

    List<PurchaseReturn> findAllByLineId(String lineId);

    Optional<PurchaseReturn> findByPurchaseOrderIdAndRequestId(String purchaseOrderId, UUID requestId);

    /** Every one of the project, in one joined read without order ids. */
    @Query("select x from PurchaseReturn x, PurchaseOrder o where o.purchaseOrderId = x.purchaseOrderId and o.projectId = :projectId")
    List<PurchaseReturn> findAllOfProject(@Param("projectId") String projectId);
}
