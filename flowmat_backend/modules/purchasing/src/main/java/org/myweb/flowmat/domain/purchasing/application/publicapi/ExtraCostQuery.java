package org.myweb.flowmat.domain.purchasing.application.publicapi;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/** What freight, duty and the like add to bought goods (docs/architecture/adr/ADR-117-purchase-extra-costs.md). No access check. */
public interface ExtraCostQuery {

    ExtraCosts costs(String projectId);

    /**
     * {@code byLot} is by {@link #lotKey}; {@code itemsWithoutLot} are the items that bear a cost on stock received without a LOT,
     * so that no shipment of it can be told to bear any.
     */
    record ExtraCosts(Map<String, PerLot> byLot, Set<String> itemsWithoutLot) {

        /** What a quantity of the LOT bears, unrounded; 0 when it bears none. */
        public BigDecimal of(String lotNo, BigDecimal quantity) {
            PerLot lot = lotNo == null ? null : byLot.get(lotKey(lotNo));
            return lot == null ? BigDecimal.ZERO : lot.amount().multiply(quantity).divide(lot.received(), 10, RoundingMode.HALF_UP);
        }

        /** LOT numbers are unique in a project whatever their case. */
        public static String lotKey(String lotNo) {
            return lotNo.trim().toLowerCase(Locale.ROOT);
        }
    }

    /** What the LOT's receipts bear together and how much they brought. */
    record PerLot(BigDecimal amount, BigDecimal received) {
    }
}
