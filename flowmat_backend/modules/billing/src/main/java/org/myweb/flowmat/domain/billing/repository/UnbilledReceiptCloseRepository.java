package org.myweb.flowmat.domain.billing.repository;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.billing.domain.entity.UnbilledReceiptClose;
import org.springframework.data.domain.Limit;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Written under the project's billing lock. */
public interface UnbilledReceiptCloseRepository extends JpaRepository<UnbilledReceiptClose, String> {
    /** The rows that stand: the newest of each receipt, where it closes it. */
    String CLOSED = "from UnbilledReceiptClose x where x.projectId = :projectId and x.action = 'close' "
        + "and x.seq = (select max(y.seq) from UnbilledReceiptClose y where y.receiptId = x.receiptId)";

    /** Holds the project's billing lock until the transaction ends (BillingLock). */
    @Query(value = "select 1 from pg_advisory_xact_lock(hashtext(:key))", nativeQuery = true)
    Integer lockKey(@Param("key") String key);

    /** Every row of the project, the earlier of a receipt first. */
    List<UnbilledReceiptClose> findAllByProjectIdOrderBySeqAsc(String projectId);

    Optional<UnbilledReceiptClose> findByProjectIdAndRequestId(String projectId, String requestId);

    Optional<UnbilledReceiptClose> findFirstByReceiptIdOrderBySeqDesc(String receiptId);

    @Query("select x " + CLOSED)
    List<UnbilledReceiptClose> findClosed(@Param("projectId") String projectId);

    @Query("select x " + CLOSED + " order by x.actedAt desc, x.closeId desc")
    List<UnbilledReceiptClose> findClosedPage(@Param("projectId") String projectId, Limit limit);

    @Query("select x " + CLOSED + " and (x.actedAt < :at or x.actedAt = :at and x.closeId < :id) order by x.actedAt desc, x.closeId desc")
    List<UnbilledReceiptClose> findClosedAfter(@Param("projectId") String projectId, @Param("at") OffsetDateTime at,
                                               @Param("id") String id, Limit limit);
}
