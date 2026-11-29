package org.myweb.flowmat.domain.billing.repository;

import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseInvoiceLine;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PurchaseInvoiceLineRepository extends JpaRepository<PurchaseInvoiceLine, String> {
    List<PurchaseInvoiceLine> findAllByInvoiceIdOrderByLineNo(String invoiceId);

    List<PurchaseInvoiceLine> findAllByInvoiceIdIn(Collection<String> invoiceIds);
}
