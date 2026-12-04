package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;

/** A return of an invoice's shipment that is on no issued credit note yet, at the invoice's unit price (ADR-070 decision 2). */
public record CreditCandidateResponse(String returnId, String returnNumber, LocalDate returnedOn, String reason, String shipmentNumber,
                                      String itemCode, String itemName, String unitCode, BigDecimal quantity, BigDecimal unitPrice,
                                      BigDecimal supplyAmount) {
}
