package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * What is waiting for an invoice at the end of a month, by customer (docs/architecture/adr/ADR-125-month-end-batch.md decision 1).
 *
 * @param lastDay          the month's last day, the date the invoices are dated unless another is chosen
 * @param companyKnown     whether the company's own business details are in; no invoice is issued before they are
 * @param earlierShipments shipments of months before this one that are still on no invoice; they are not in the rows
 * @param earliestMonth    the first such month, like 2041-07; null when there is none
 */
public record MonthInvoicesResponse(String projectId, String month, LocalDate lastDay, boolean companyKnown, List<Customer> customers,
                                    int earlierShipments, String earliestMonth) {

    /**
     * @param taxType the tax type of the customer's newest invoice that stands, taxable when it has none
     * @param blocked why no invoice can be issued for it here: not_customer, too_many_shipments or nothing_to_charge; null when one can
     */
    public record Customer(String partnerId, String partnerName, String taxType, BigDecimal supplyAmount,
                           List<InvoiceCandidateResponse> shipments, String blocked) {
    }
}
