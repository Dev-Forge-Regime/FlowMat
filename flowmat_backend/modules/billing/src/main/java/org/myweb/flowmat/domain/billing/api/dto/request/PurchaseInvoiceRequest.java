package org.myweb.flowmat.domain.billing.api.dto.request;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * A supplier's invoice for its receipts (ADR-058 decisions 2-4).
 *
 * @param issueDate             the date on the supplier's invoice
 * @param taxType               taxable, zero_rated or exempt
 * @param supplierInvoiceNumber the supplier's own number for it, once per supplier; null when not given
 * @param supplierTotal         the total on the supplier's invoice; when given it must be what the receipts work out to
 * @param requestId             the screen's id for this request; sent again, it answers the invoice it already recorded
 */
public record PurchaseInvoiceRequest(String projectId, String partnerId, List<String> receiptIds, LocalDate issueDate, String taxType,
                                     String supplierInvoiceNumber, BigDecimal supplierTotal, String note, String requestId) {
}
