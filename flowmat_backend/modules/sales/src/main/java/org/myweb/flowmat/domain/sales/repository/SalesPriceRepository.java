package org.myweb.flowmat.domain.sales.repository;

import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.sales.domain.entity.SalesPrice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface SalesPriceRepository extends JpaRepository<SalesPrice, String> {
    List<SalesPrice> findAllByProjectId(String projectId);

    List<SalesPrice> findAllByProjectIdAndPartnerId(String projectId, String partnerId);

    Optional<SalesPrice> findByProjectIdAndPartnerIdAndItemId(String projectId, String partnerId, String itemId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select p from SalesPrice p where p.priceId = :id")
    Optional<SalesPrice> findForUpdate(@Param("id") String priceId);

    /** Holds a lock on a key until the transaction ends; one customer and item get a price one at a time. */
    @Query(value = "select 1 from pg_advisory_xact_lock(hashtext(:key))", nativeQuery = true)
    Integer lockKey(@Param("key") String key);
}
