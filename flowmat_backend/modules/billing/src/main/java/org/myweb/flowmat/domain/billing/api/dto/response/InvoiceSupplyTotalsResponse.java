package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.util.List;

/**
 * Supply amounts of the invoices issued in a period, cancelled ones left out (docs/architecture/adr/ADR-062-overview.md).
 *
 * @param months the months that have any, oldest first
 */
public record InvoiceSupplyTotalsResponse(BigDecimal supplyAmount, List<Month> months) {

    /** @param month as yyyy-MM */
    public record Month(String month, BigDecimal supplyAmount) {
    }
}
