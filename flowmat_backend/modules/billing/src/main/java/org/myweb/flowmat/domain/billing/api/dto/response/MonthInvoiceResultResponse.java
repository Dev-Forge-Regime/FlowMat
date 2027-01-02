package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.util.List;

/** What a batch of invoices came to, one row for each customer asked for and in the order asked (ADR-125 decision 3). */
public record MonthInvoiceResultResponse(int issued, int skipped, List<Row> rows) {

    /**
     * @param outcome       issued or skipped
     * @param invoiceId     the invoice, when issued; a repeat tells of the one already made
     * @param reason        why it was skipped: already_invoiced, shipment_cancelled, cancelled_since, or refused
     * @param message       the refusal in words, when skipped
     */
    public record Row(String partnerId, String outcome, String invoiceId, String invoiceNumber, BigDecimal totalAmount, String reason,
                      String message) {
    }
}
