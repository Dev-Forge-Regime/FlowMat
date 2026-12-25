package org.myweb.flowmat.domain.billing.repository;

import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.billing.domain.entity.CustomerPayment;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CustomerPaymentRepository extends JpaRepository<CustomerPayment, String>, JpaSpecificationExecutor<CustomerPayment> {
    List<CustomerPayment> findAllByProjectId(String projectId);

    List<CustomerPayment> findAllByProjectIdAndReceivedOnBetween(String projectId, java.time.LocalDate from,
        java.time.LocalDate to);

    long countByProjectId(String projectId);

    Optional<CustomerPayment> findByProjectIdAndRequestId(String projectId, String requestId);

    /** The payment's project, read without loading the payment, so the payment is first read after the billing lock is held. */
    @Query("select p.projectId from CustomerPayment p where p.paymentId = :id")
    Optional<String> projectOf(@Param("id") String paymentId);
}
