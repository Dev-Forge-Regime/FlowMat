package org.myweb.flowmat.domain.billing.repository;

import java.time.LocalDate;
import java.time.OffsetDateTime;

/** A receipt on a purchase invoice's line with when the invoice stood; cancelled invoices keep their lines. */
public record InvoiceReceiptRow(String receiptId, String invoiceId, String status, LocalDate issueDate, OffsetDateTime cancelledAt) {
}
