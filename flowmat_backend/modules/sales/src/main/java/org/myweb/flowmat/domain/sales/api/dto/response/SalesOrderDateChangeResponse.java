package org.myweb.flowmat.domain.sales.api.dto.response;

import java.time.LocalDate;
import java.time.OffsetDateTime;

/** A due date moved after the order was confirmed (ADR-120 decision 4); no line for the order's own date. */
public record SalesOrderDateChangeResponse(String changeId, String lineId, Integer lineNo, LocalDate previousDate, LocalDate dueDate,
                                           String reason, String changedBy, OffsetDateTime changedAt) {
}
