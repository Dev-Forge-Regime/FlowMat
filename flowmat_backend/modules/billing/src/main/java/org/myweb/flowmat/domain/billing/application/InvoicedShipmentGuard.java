package org.myweb.flowmat.domain.billing.application;

import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.repository.InvoicedShipmentRepository;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.sales.application.publicapi.ShipmentCancelGuard;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Component;

/** A shipment on an issued invoice is not cancelled; the invoice is cancelled first (ADR-056 decision 8). */
@Component
@RequiredArgsConstructor
class InvoicedShipmentGuard implements ShipmentCancelGuard {
    private final InvoicedShipmentRepository invoiced;
    private final SalesInvoiceRepository invoices;

    @Override
    public void checkCancel(String projectId, String shipmentId) {
        invoiced.findById(shipmentId).filter(row -> row.getProjectId().equals(projectId)).ifPresent(row -> {
            String number = invoices.findById(row.getInvoiceId()).map(invoice -> invoice.getInvoiceNumber()).orElse(row.getInvoiceId());
            throw new BusinessException(ErrorCode.CONFLICT, "The shipment is on invoice " + number + "; cancel the invoice first.");
        });
    }
}
