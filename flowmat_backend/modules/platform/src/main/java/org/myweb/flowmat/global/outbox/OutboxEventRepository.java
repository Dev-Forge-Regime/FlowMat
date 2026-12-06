package org.myweb.flowmat.global.outbox;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface OutboxEventRepository extends JpaRepository<OutboxEvent, UUID> {

    /**
     * Pending events that are due, oldest first, locked for this dispatcher; rows another dispatcher holds are skipped. The lock
     * is FOR NO KEY UPDATE so a handler's delivery row, whose foreign key takes a key-share lock on the event, does not wait for it.
     */
    @Query(value = """
        select * from outbox_event
        where status = 'pending' and next_attempt_at <= :now
        order by occurred_at, event_id
        limit :limit
        for no key update skip locked
        """, nativeQuery = true)
    List<OutboxEvent> lockDue(@Param("now") OffsetDateTime now, @Param("limit") int limit);

    /** Whether an earlier event of the same aggregate is not delivered yet (ADR-080 decision 4). */
    @Query(value = """
        select exists (select 1 from outbox_event
            where aggregate_id = :aggregateId and aggregate_version < :version and status <> 'delivered')
        """, nativeQuery = true)
    boolean earlierOpen(@Param("aggregateId") String aggregateId, @Param("version") long version);

    List<OutboxEvent> findAllByAggregateIdOrderByAggregateVersion(String aggregateId);
}
