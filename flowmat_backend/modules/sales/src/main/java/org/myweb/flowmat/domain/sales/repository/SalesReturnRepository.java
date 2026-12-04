package org.myweb.flowmat.domain.sales.repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.sales.domain.entity.SalesReturn;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface SalesReturnRepository extends JpaRepository<SalesReturn, String> {
    List<SalesReturn> findAllByProjectId(String projectId);

    List<SalesReturn> findAllBySalesOrderIdIn(Collection<String> salesOrderIds);

    List<SalesReturn> findAllByShipmentLineIdIn(Collection<String> shipmentLineIds);

    List<SalesReturn> findAllByShipmentIdIn(Collection<String> shipmentIds);

    long countByProjectId(String projectId);

    Optional<SalesReturn> findByProjectIdAndRequestId(String projectId, String requestId);

    /** The order of a return, read without loading it, so the return is loaded only once its order is locked. */
    @Query("select r.salesOrderId from SalesReturn r where r.returnId = :id")
    Optional<String> findOrderIdOf(@Param("id") String returnId);
}
