package org.myweb.flowmat.domain.billing.repository;

import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.billing.domain.entity.ExpensePlan;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ExpensePlanRepository extends JpaRepository<ExpensePlan, String> {
    List<ExpensePlan> findAllByProjectId(String projectId);

    @Query("select p.projectId from ExpensePlan p where p.expensePlanId = :id")
    Optional<String> projectOf(@Param("id") String expensePlanId);

    /** Holds a lock on a key until the transaction ends. */
    @Query(value = "select 1 from pg_advisory_xact_lock(hashtext(:key))", nativeQuery = true)
    Integer lockKey(@Param("key") String key);
}
