package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;

/** A shipment to the customer that is on no issued invoice yet, with its supply amount in whole won. */
public record InvoiceCandidateResponse(String shipmentId, String shipmentNumber, String orderNumber, String customerReference,
                                       LocalDate shippedOn, int lines, BigDecimal supplyAmount) {
}
