package org.myweb.flowmat.domain.sales.api.dto.request;

import java.math.BigDecimal;

/** One line of a quote: an active item of the project, more than 0 of it, at 0 or more each (ADR-053 decision 3). */
public record SalesOrderLineRequest(String itemId, BigDecimal quantity, BigDecimal unitPrice, String note) {
}
