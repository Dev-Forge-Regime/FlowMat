package org.myweb.flowmat.domain.billing.api.dto.request;

import java.time.LocalDate;
import java.util.List;

/**
 * An invoice for shipments to one customer (ADR-056 decisions 3-5).
 *
 * @param taxType   taxable, zero_rated or exempt
 * @param requestId the screen's id for this request; sent again, it answers the invoice it already made
 */
public record SalesInvoiceRequest(String projectId, String partnerId, List<String> shipmentIds, LocalDate issueDate, String taxType,
                                  String note, String requestId) {
}
