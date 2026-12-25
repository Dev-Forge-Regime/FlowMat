package org.myweb.flowmat.domain.billing.repository;

import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.billing.domain.entity.BillingPeriodClose;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Written under the project's billing lock. */
public interface BillingPeriodCloseRepository extends JpaRepository<BillingPeriodClose, String> {
    /** Holds the project's billing lock until the transaction ends (BillingLock). */
    @Query(value = "select 1 from pg_advisory_xact_lock(hashtext(:key))", nativeQuery = true)
    Integer lockKey(@Param("key") String key);

    Optional<BillingPeriodClose> findFirstByProjectIdOrderBySeqDesc(String projectId);

    Optional<BillingPeriodClose> findByProjectIdAndRequestId(String projectId, String requestId);

    List<BillingPeriodClose> findAllByProjectIdOrderBySeqDesc(String projectId);
}
