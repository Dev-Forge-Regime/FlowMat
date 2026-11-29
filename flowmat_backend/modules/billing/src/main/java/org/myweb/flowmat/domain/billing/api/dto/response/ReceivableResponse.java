package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * What one customer owes on a date (ADR-057 decision 5): issued invoices, what was received on them, the balance by how long it is
 * past due, and money received that is on no invoice yet. notDue + days1To30 + days31To60 + days61To90 + over90 = balance.
 */
public record ReceivableResponse(String partnerId, String partnerName, BigDecimal invoiced, BigDecimal received, BigDecimal balance,
                                 BigDecimal unapplied, BigDecimal notDue, BigDecimal days1To30, BigDecimal days31To60,
                                 BigDecimal days61To90, BigDecimal over90, int openInvoices, LocalDate oldestOpenDueDate) {
}
