package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** The invoices and credit notes behind a row of the trade status (ADR-121 decision 6), newest first; {@code more} when not all are here. */
public record TradeDocumentsResponse(List<Document> documents, boolean more) {

    /** @param invoiceId the invoice, or the one a credit note is for; a credit note's amounts are below 0 */
    public record Document(String kind, String invoiceId, String number, LocalDate issueDate, String partnerName, BigDecimal quantity,
                           BigDecimal supplyAmount) {
    }
}
