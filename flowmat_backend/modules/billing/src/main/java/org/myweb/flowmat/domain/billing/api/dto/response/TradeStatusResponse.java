package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * What was sold or bought in a period beside an earlier one (docs/architecture/adr/ADR-121-trade-status.md), largest first. The
 * totals are the month totals of the same days. All days are included.
 */
public record TradeStatusResponse(LocalDate from, LocalDate to, LocalDate earlierFrom, LocalDate earlierTo, BigDecimal supplyAmount,
                                  BigDecimal earlierSupplyAmount, List<Row> rows) {

    /**
     * By partner there is no item and no quantity, as units differ; by item there is no partner. An item sold in two units has two
     * rows. Codes and names are those of the latest document.
     */
    public record Row(String partnerId, String partnerName, String itemId, String itemCode, String itemName, String unitCode,
                      BigDecimal quantity, BigDecimal supplyAmount, BigDecimal earlierQuantity, BigDecimal earlierSupplyAmount) {
    }
}
