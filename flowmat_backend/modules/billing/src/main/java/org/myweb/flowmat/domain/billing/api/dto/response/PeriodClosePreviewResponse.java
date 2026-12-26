package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;

/**
 * What the months about to close hold (ADR-102), to be read before closing; nothing here stops it. fromMonth is null when no
 * month is closed yet, so every month up to throughMonth closes. Cancelled documents are not counted.
 */
public record PeriodClosePreviewResponse(String fromMonth, String throughMonth, Sum salesInvoices, Sum purchaseInvoices,
                                         Sum customerPayments, Sum supplierPayments, long unbilledReceipts, Sum purchaseCreditNotes) {

    public record Sum(int count, BigDecimal total) {
    }
}
