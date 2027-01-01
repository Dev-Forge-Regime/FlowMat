package org.myweb.flowmat.domain.billing.repository;

import org.myweb.flowmat.domain.billing.domain.entity.SupplierRefund;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface SupplierRefundRepository extends JpaRepository<SupplierRefund, String>, JpaSpecificationExecutor<SupplierRefund> {
    List<SupplierRefund> findAllByProjectId(String projectId);

    List<SupplierRefund> findAllByPaymentIdInAndStatus(Collection<String> paymentIds, String status);

    Optional<SupplierRefund> findByProjectIdAndRequestId(String projectId, String requestId);

    long countByProjectId(String projectId);

    @Query("select r.projectId from SupplierRefund r where r.refundId = :id")
    Optional<String> projectOf(@Param("id") String refundId);
}
