package org.myweb.flowmat.domain.billing.repository;

import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPayment;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface SupplierPaymentRepository extends JpaRepository<SupplierPayment, String>, JpaSpecificationExecutor<SupplierPayment> {
    List<SupplierPayment> findAllByProjectId(String projectId);

    long countByProjectId(String projectId);

    Optional<SupplierPayment> findByProjectIdAndRequestId(String projectId, String requestId);

    /** The payment's project, read without loading the payment, so the payment is first read after the billing lock is held. */
    @Query("select p.projectId from SupplierPayment p where p.paymentId = :id")
    Optional<String> projectOf(@Param("id") String paymentId);
}
