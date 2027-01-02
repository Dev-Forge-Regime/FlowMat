package org.myweb.flowmat.domain.billing.repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.billing.domain.entity.CustomerRefund;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Written under the project's billing lock. */
public interface CustomerRefundRepository extends JpaRepository<CustomerRefund, String>, JpaSpecificationExecutor<CustomerRefund> {
    List<CustomerRefund> findAllByProjectId(String projectId);

    List<CustomerRefund> findAllByPaymentIdIn(Collection<String> paymentIds);

    long countByProjectId(String projectId);

    Optional<CustomerRefund> findByProjectIdAndRequestId(String projectId, String requestId);

    @Query("select r.projectId from CustomerRefund r where r.refundId = :id")
    Optional<String> projectOf(@Param("id") String refundId);
}
