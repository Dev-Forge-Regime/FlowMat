package org.myweb.flowmat.domain.sales.repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.sales.domain.entity.CustomerItemCode;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CustomerItemCodeRepository extends JpaRepository<CustomerItemCode, String> {
    List<CustomerItemCode> findAllByProjectId(String projectId);

    List<CustomerItemCode> findAllByProjectIdAndPartnerId(String projectId, String partnerId);

    List<CustomerItemCode> findAllByProjectIdAndPartnerIdAndItemIdIn(String projectId, String partnerId, Collection<String> itemIds);

    /** Whose code it is, without reading the code itself: it is read under the lock, as it is then. */
    @Query("select c.projectId as projectId, c.partnerId as partnerId from CustomerItemCode c where c.codeId = :id")
    Optional<Owner> ownerOf(@Param("id") String codeId);

    interface Owner {
        String getProjectId();
        String getPartnerId();
    }

    /** Holds a lock on a key until the transaction ends; one customer's codes change one at a time. */
    @Query(value = "select 1 from pg_advisory_xact_lock(hashtext(:key))", nativeQuery = true)
    Integer lockKey(@Param("key") String key);
}
