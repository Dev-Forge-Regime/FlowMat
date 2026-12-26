package org.myweb.flowmat.domain.billing.repository;

import org.springframework.data.repository.query.Param;
import org.springframework.data.jpa.repository.Query;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseInvoiceLine;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PurchaseInvoiceLineRepository extends JpaRepository<PurchaseInvoiceLine, String> {
    List<PurchaseInvoiceLine> findAllByInvoiceIdOrderByLineNo(String invoiceId);

    List<PurchaseInvoiceLine> findAllByInvoiceIdIn(Collection<String> invoiceIds);

    /** Every receipt on the project's purchase invoices dated up to a day, in one joined read. */
    @Query("""
        select new org.myweb.flowmat.domain.billing.repository.InvoiceReceiptRow(l.receiptId, i.invoiceId, i.status, i.issueDate,
            i.cancelledAt)
        from PurchaseInvoiceLine l, PurchaseInvoice i
        where i.invoiceId = l.invoiceId and i.projectId = :projectId and i.issueDate <= :day
        """)
    List<InvoiceReceiptRow> findBilledUpTo(@Param("projectId") String projectId, @Param("day") LocalDate day);
}
