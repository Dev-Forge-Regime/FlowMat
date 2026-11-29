package org.myweb.flowmat.domain.billing.repository;

import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.billing.domain.entity.SalesInvoiceLine;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SalesInvoiceLineRepository extends JpaRepository<SalesInvoiceLine, String> {
    List<SalesInvoiceLine> findAllByInvoiceIdOrderByLineNo(String invoiceId);

    List<SalesInvoiceLine> findAllByInvoiceIdIn(Collection<String> invoiceIds);
}
