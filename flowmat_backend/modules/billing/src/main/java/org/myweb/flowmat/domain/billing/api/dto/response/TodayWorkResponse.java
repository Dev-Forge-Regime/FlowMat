package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * What the project has to do on {@code today} (docs/architecture/adr/ADR-111-today-work.md). {@code toPay} holds what is due on or
 * before {@code payUntil}; {@code brokenPromises} counts the customers who did not pay by the day they promised (ADR-113).
 */
public record TodayWorkResponse(LocalDate today, LocalDate payUntil, Group toShip, Group toInvoice, Group toCollect, Group toPay,
                                Group lateDeliveries, int brokenPromises) {

    /**
     * {@code count} and {@code amount} are of everything; {@code rows} are the oldest of them only. {@code amount} leaves out
     * the {@code unpricedLines} that have no price.
     */
    public record Group(int count, BigDecimal amount, int unpricedLines, List<Row> rows) {
    }

    /** One document: {@code id} is the sales order, shipment, invoice or purchase order, {@code date} the day it was due or shipped. */
    public record Row(String id, String number, String partnerName, LocalDate date, BigDecimal amount) {
    }
}
