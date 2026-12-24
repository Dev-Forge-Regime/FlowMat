package org.myweb.flowmat.domain.billing.repository;

import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.billing.domain.entity.InvoicedReceipt;
import org.springframework.data.jpa.repository.JpaRepository;

public interface InvoicedReceiptRepository extends JpaRepository<InvoicedReceipt, String> {
    List<InvoicedReceipt> findAllByReceiptIdIn(Collection<String> receiptIds);

    List<InvoicedReceipt> findAllByInvoiceId(String invoiceId);

    List<InvoicedReceipt> findAllByProjectId(String projectId);
}
