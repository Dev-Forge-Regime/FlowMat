package org.myweb.flowmat.domain.sales.repository;

import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.sales.domain.entity.CustomerItemCode;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CustomerItemCodeRepository extends JpaRepository<CustomerItemCode, String> {
    List<CustomerItemCode> findAllByProjectIdAndPartnerId(String projectId, String partnerId);

    List<CustomerItemCode> findAllByProjectIdAndPartnerIdAndItemIdIn(String projectId, String partnerId, Collection<String> itemIds);

    /** Holds a lock on a key until the transaction ends; one customer's codes change one at a time. */
    @Query(value = "select 1 from pg_advisory_xact_lock(hashtext(:key))", nativeQuery = true)
    Integer lockKey(@Param("key") String key);
}
