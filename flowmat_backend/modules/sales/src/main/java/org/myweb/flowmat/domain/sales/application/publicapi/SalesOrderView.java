package org.myweb.flowmat.domain.sales.application.publicapi;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** What shipping (E3) and planning (E4) may know of a sales order: who it is for, by when, and what (ADR-053 decision 6). */
public record SalesOrderView(String salesOrderId, String projectId, String orderNumber, String status, String partnerId,
                             String partnerName, LocalDate dueDate, List<Line> lines) {

    /** One line: the item and how much of it. */
    public record Line(String lineId, int lineNo, String itemId, BigDecimal quantity) {
    }
}
