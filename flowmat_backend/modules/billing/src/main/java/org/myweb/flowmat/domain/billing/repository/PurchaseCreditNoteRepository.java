package org.myweb.flowmat.domain.billing.repository;

import org.myweb.flowmat.domain.billing.domain.entity.PurchaseCreditNote;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface PurchaseCreditNoteRepository extends JpaRepository<PurchaseCreditNote, String> {
    List<PurchaseCreditNote> findAllByProjectId(String projectId);

    List<PurchaseCreditNote> findAllByInvoiceIdInAndStatus(Collection<String> invoiceIds, String status);

    Optional<PurchaseCreditNote> findByProjectIdAndRequestId(String projectId, String requestId);

    long countByProjectId(String projectId);

    @Query("select c.projectId from PurchaseCreditNote c where c.creditNoteId = :id")
    Optional<String> projectOf(@Param("id") String creditNoteId);
}
