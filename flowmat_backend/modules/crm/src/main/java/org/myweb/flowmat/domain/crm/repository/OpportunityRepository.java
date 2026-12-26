package org.myweb.flowmat.domain.crm.repository;

import jakarta.persistence.LockModeType;
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.crm.domain.entity.Opportunity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface OpportunityRepository extends JpaRepository<Opportunity, String>, JpaSpecificationExecutor<Opportunity> {
    /** What each stage adds up to; an amount by its probability is rounded down to whole won, one at a time. */
    @Query(value = """
        select stage as stage, count(*) as count, coalesce(sum(expected_amount), 0) as amount,
            coalesce(sum(trunc(expected_amount * probability / 100)), 0) as weighted,
            count(*) filter (where expected_amount is null or probability is null) as unjudged
        from opportunity where project_id = :projectId group by stage
        """, nativeQuery = true)
    List<StageSum> sumByStage(@Param("projectId") String projectId);

    interface StageSum {
        String getStage();

        long getCount();

        BigDecimal getAmount();

        BigDecimal getWeighted();

        long getUnjudged();
    }

    long countByProjectId(String projectId);

    Optional<Opportunity> findBySalesOrderId(String salesOrderId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select o from Opportunity o where o.opportunityId = :id")
    Optional<Opportunity> findForUpdate(@Param("id") String opportunityId);

    /** Holds a lock on a key until the transaction ends; a project's opportunity numbers are handed out one at a time. */
    @Query(value = "select 1 from pg_advisory_xact_lock(hashtext(:key))", nativeQuery = true)
    Integer lockKey(@Param("key") String key);
}
