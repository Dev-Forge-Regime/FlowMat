package org.myweb.flowmat.domain.billing.repository;

import jakarta.persistence.LockModeType;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.billing.domain.entity.SalesInvoice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface SalesInvoiceRepository extends JpaRepository<SalesInvoice, String>, JpaSpecificationExecutor<SalesInvoice> {
    List<SalesInvoice> findAllByProjectId(String projectId);

    /** Not cancelled and with something left to pay, newest first; one partner's when a partner is given. */
    @Query("""
        select i from SalesInvoice i
        where i.projectId = :projectId and i.status = 'issued' and (:partnerId is null or i.partnerId = :partnerId)
          and i.totalAmount > (select coalesce(sum(a.amount), 0) from PaymentAllocation a where a.invoiceId = i.invoiceId and a.releasedAt is null)
            + (select coalesce(sum(c.totalAmount), 0) from SalesCreditNote c where c.invoiceId = i.invoiceId and c.status = 'issued')
            + (select coalesce(sum(w.amount), 0) from SalesWriteOff w where w.invoiceId = i.invoiceId and w.status = 'issued')
        order by i.createdAt desc, i.invoiceId desc
        """)
    List<SalesInvoice> findOpen(@Param("projectId") String projectId, @Param("partnerId") String partnerId);

    /** Supply amounts by day of issue, cancelled invoices and opening balances left out; one partner's when a partner is given. */
    @Query("""
        select i.issueDate as day, sum(i.supplyAmount) as supplyAmount from SalesInvoice i
        where i.projectId = :projectId and i.status = 'issued' and i.issueDate between :from and :to
          and i.opening = false and (:partnerId is null or i.partnerId = :partnerId)
        group by i.issueDate order by i.issueDate
        """)
    List<DaySupply> sumSupplyByDay(@Param("projectId") String projectId, @Param("from") LocalDate from, @Param("to") LocalDate to,
                                   @Param("partnerId") String partnerId);

    /** Each partner and name on an invoice, those of the newest invoice first. */
    @Query("select i.partnerId as partnerId, i.partnerName as partnerName from SalesInvoice i where i.projectId = :projectId "
        + "group by i.partnerId, i.partnerName order by max(i.createdAt) desc, i.partnerName")
    List<PartnerName> findPartnerNames(@Param("projectId") String projectId);

    /** Opening balances (ADR-126) are numbered apart from invoices. */
    long countByProjectIdAndOpening(String projectId, boolean opening);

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
