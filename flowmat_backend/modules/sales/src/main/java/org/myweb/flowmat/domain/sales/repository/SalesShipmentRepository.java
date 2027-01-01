package org.myweb.flowmat.domain.sales.repository;

import jakarta.persistence.LockModeType;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.sales.domain.entity.SalesShipment;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface SalesShipmentRepository extends JpaRepository<SalesShipment, String> {
    List<SalesShipment> findAllByProjectId(String projectId);

    @Query("select s.shipmentId from SalesShipment s where s.projectId = :projectId and s.status = 'shipped'")
    List<String> findShippedIds(@Param("projectId") String projectId);

    List<SalesShipment> findAllBySalesOrderIdIn(Collection<String> salesOrderIds);

    long countByProjectId(String projectId);

    Optional<SalesShipment> findByProjectIdAndRequestId(String projectId, String requestId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from SalesShipment s where s.shipmentId = :id")
    Optional<SalesShipment> findForUpdate(@Param("id") String shipmentId);
}
