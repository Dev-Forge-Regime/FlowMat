package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * What is owed to one supplier on a date (ADR-058 decision 6): recorded purchase invoices, what was paid on them, the balance by how
 * long it is past due, and money paid that is on no invoice yet. notDue + days1To30 + days31To60 + days61To90 + over90 = balance.
 */
public record PayableResponse(String partnerId, String partnerName, BigDecimal invoiced, BigDecimal paid, BigDecimal balance,
                              BigDecimal unapplied, BigDecimal notDue, BigDecimal days1To30, BigDecimal days31To60,
                              BigDecimal days61To90, BigDecimal over90, int openInvoices, LocalDate oldestOpenDueDate) {
}
