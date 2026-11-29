package org.myweb.flowmat.domain.billing.repository;

import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.billing.domain.entity.SalesInvoice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface SalesInvoiceRepository extends JpaRepository<SalesInvoice, String> {
    List<SalesInvoice> findAllByProjectId(String projectId);

    long countByProjectId(String projectId);

    Optional<SalesInvoice> findByProjectIdAndRequestId(String projectId, String requestId);

    /** The invoice's project, read without loading the invoice, so the billing lock is taken before the invoice's row. */
    @Query("select i.projectId from SalesInvoice i where i.invoiceId = :id")
    Optional<String> projectOf(@Param("id") String invoiceId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select i from SalesInvoice i where i.invoiceId = :id")
    Optional<SalesInvoice> findForUpdate(@Param("id") String invoiceId);

    /** Holds a lock on a key until the transaction ends; a project's invoice numbers and invoiced shipments change one at a time. */
    @Query(value = "select 1 from pg_advisory_xact_lock(hashtext(:key))", nativeQuery = true)
    Integer lockKey(@Param("key") String key);
}
