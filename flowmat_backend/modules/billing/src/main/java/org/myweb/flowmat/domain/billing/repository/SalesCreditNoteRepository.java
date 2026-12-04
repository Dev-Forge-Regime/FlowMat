package org.myweb.flowmat.domain.billing.repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.billing.domain.entity.SalesCreditNote;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Written under the project's billing lock. */
public interface SalesCreditNoteRepository extends JpaRepository<SalesCreditNote, String> {
    List<SalesCreditNote> findAllByProjectId(String projectId);

    List<SalesCreditNote> findAllByInvoiceIdIn(Collection<String> invoiceIds);

    long countByProjectId(String projectId);

    Optional<SalesCreditNote> findByProjectIdAndRequestId(String projectId, String requestId);

    @Query("select c.projectId from SalesCreditNote c where c.creditNoteId = :id")
    Optional<String> projectOf(@Param("id") String creditNoteId);
}
