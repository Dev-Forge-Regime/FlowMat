package org.myweb.flowmat.domain.billing.repository;

import java.time.LocalDate;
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

    /** What issued credit notes took off supply amounts, below zero, by day of issue; one partner's when a partner is given. */
    @Query("""
        select c.issueDate as day, -sum(c.supplyAmount) as supplyAmount from SalesCreditNote c
        where c.projectId = :projectId and c.status = 'issued' and c.issueDate between :from and :to
          and (:partnerId is null or c.partnerId = :partnerId)
        group by c.issueDate
        """)
    List<DaySupply> sumCreditedByDay(@Param("projectId") String projectId, @Param("from") LocalDate from, @Param("to") LocalDate to,
                                     @Param("partnerId") String partnerId);
}
