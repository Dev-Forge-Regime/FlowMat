package org.myweb.flowmat.domain.partner.repository;

import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.partner.domain.entity.Partner;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PartnerRepository extends JpaRepository<Partner, String> {
    List<Partner> findAllByProjectId(String projectId);

    /** The project's partner with this name, ignoring case as the unique index does. */
    @Query("select p from Partner p where p.projectId = :projectId and lower(p.partnerName) = lower(:name)")
    Optional<Partner> findByName(@Param("projectId") String projectId, @Param("name") String name);

    /** The project's partner with this code, ignoring case as the unique index does. */
    @Query("select p from Partner p where p.projectId = :projectId and lower(p.partnerCode) = lower(:code)")
    Optional<Partner> findByCode(@Param("projectId") String projectId, @Param("code") String code);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select p from Partner p where p.partnerId = :id")
    Optional<Partner> findForUpdate(@Param("id") String partnerId);

    /** Holds a lock on a key until the transaction ends; a project's partner names and codes change one at a time. */
    @Query(value = "select 1 from pg_advisory_xact_lock(hashtext(:key))", nativeQuery = true)
    Integer lockKey(@Param("key") String key);
}
