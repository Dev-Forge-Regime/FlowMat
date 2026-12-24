package org.myweb.flowmat.domain.billing.repository;

import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.billing.domain.entity.InvoicedReceipt;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface InvoicedReceiptRepository extends JpaRepository<InvoicedReceipt, String> {
    List<InvoicedReceipt> findAllByReceiptIdIn(Collection<String> receiptIds);

    List<InvoicedReceipt> findAllByInvoiceId(String invoiceId);

    @Query("select one.receiptId from InvoicedReceipt one where one.projectId = :projectId")
    List<String> findReceiptIdsByProjectId(@Param("projectId") String projectId);
}
