package org.myweb.flowmat.domain.inventory.repository;

import jakarta.persistence.LockModeType;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.inventory.domain.entity.LotMaster;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface LotMasterRepository extends JpaRepository<LotMaster, String>, JpaSpecificationExecutor<LotMaster> {

    boolean existsByProjectIdAndLotNoIgnoreCase(String projectId, String lotNo);

    List<LotMaster> findAllByProjectIdOrderByCreatedAtDesc(String projectId);

    List<LotMaster> findAllByProjectIdAndItemIdOrderByCreatedAtDesc(String projectId, String itemId);

    /** Open LOTs with stock on hand that run out before a day, the first to run out first. */
    @Query("""
        select l from LotMaster l
        where l.projectId = :projectId and l.expiryDate < :until and (l.lotStatus is null or l.lotStatus <> 'closed')
          and (select sum(i.quantity) from Inventory i where i.lotId = l.lotId and i.deletedYn = 'N') > 0
        order by l.expiryDate, l.lotNo
        """)
    List<LotMaster> findHeldExpiringBefore(@Param("projectId") String projectId, @Param("until") LocalDate until);

    /** How many open LOTs with stock on hand run out on a day or after it. */
    @Query("""
        select count(l) from LotMaster l
        where l.projectId = :projectId and l.expiryDate >= :from and (l.lotStatus is null or l.lotStatus <> 'closed')
          and (select sum(i.quantity) from Inventory i where i.lotId = l.lotId and i.deletedYn = 'N') > 0
        """)
    long countHeldExpiringFrom(@Param("projectId") String projectId, @Param("from") LocalDate from);

    /** Stock writers share this transaction lock; a lifecycle change must exclude every one of them. */
    @Query(value = "select pg_try_advisory_xact_lock_shared(hashtext('flowmat-lot-lifecycle'), hashtext(:lotId))", nativeQuery = true)
    boolean tryStockLifecycleLock(@Param("lotId") String lotId);

    /** Try rather than wait: callers may already hold stock rows that the lifecycle change needs. */
    @Query(value = "select pg_try_advisory_xact_lock(hashtext('flowmat-lot-lifecycle'), hashtext(:lotId))", nativeQuery = true)
    boolean tryExclusiveLifecycleLock(@Param("lotId") String lotId);

    /** Locks the LOT row until the transaction ends, so two re-checks of its status take turns (LotStatusResync). */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select l from LotMaster l where l.lotId = :lotId")
    Optional<LotMaster> findForUpdate(@Param("lotId") String lotId);

    @Query("select l.projectId from LotMaster l where l.lotId = :id")
    Optional<String> findProjectIdOf(@Param("id") String lotId);
}
