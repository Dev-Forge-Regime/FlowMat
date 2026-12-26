package org.myweb.flowmat.domain.billing.repository;

import java.time.LocalDate;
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

    /** What recorded credit notes took off supply amounts, below zero, by day of issue; one partner's when a partner is given. */
    @Query("""
        select c.issueDate as day, -sum(c.supplyAmount) as supplyAmount from PurchaseCreditNote c
        where c.projectId = :projectId and c.status = 'recorded' and c.issueDate between :from and :to
          and (:partnerId is null or c.partnerId = :partnerId)
        group by c.issueDate
        """)
    List<DaySupply> sumCreditedByDay(@Param("projectId") String projectId, @Param("from") LocalDate from, @Param("to") LocalDate to,
                                     @Param("partnerId") String partnerId);
}
