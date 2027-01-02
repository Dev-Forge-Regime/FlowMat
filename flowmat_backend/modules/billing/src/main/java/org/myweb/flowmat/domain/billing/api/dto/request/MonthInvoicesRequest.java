package org.myweb.flowmat.domain.billing.api.dto.request;

import java.time.LocalDate;
import java.util.List;

/**
 * One invoice for each of these customers (ADR-125 decision 2).
 *
 * @param requestId the screen's id for this batch; sent again, a customer already invoiced by it gets no second invoice
 */
public record MonthInvoicesRequest(String projectId, LocalDate issueDate, List<Customer> customers, String requestId) {

    /** @param shipmentIds the shipments as they were shown; when any of them cannot be invoiced any more, none of them is */
    public record Customer(String partnerId, String taxType, List<String> shipmentIds) {
    }
}
