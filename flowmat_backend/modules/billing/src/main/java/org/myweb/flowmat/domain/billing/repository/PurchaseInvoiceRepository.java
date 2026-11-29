package org.myweb.flowmat.domain.billing.repository;

import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseInvoice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PurchaseInvoiceRepository extends JpaRepository<PurchaseInvoice, String> {
    List<PurchaseInvoice> findAllByProjectId(String projectId);

    long countByProjectId(String projectId);

    Optional<PurchaseInvoice> findByProjectIdAndRequestId(String projectId, String requestId);

    @Query("select i.projectId from PurchaseInvoice i where i.invoiceId = :id")
    Optional<String> projectOf(@Param("id") String invoiceId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select i from PurchaseInvoice i where i.invoiceId = :id")
    Optional<PurchaseInvoice> findForUpdate(@Param("id") String invoiceId);
}
