package org.myweb.flowmat.domain.billing.repository;

import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.billing.domain.entity.InvoicedShipment;
import org.springframework.data.jpa.repository.JpaRepository;

public interface InvoicedShipmentRepository extends JpaRepository<InvoicedShipment, String> {
    List<InvoicedShipment> findAllByShipmentIdIn(Collection<String> shipmentIds);

    List<InvoicedShipment> findAllByInvoiceId(String invoiceId);
}
