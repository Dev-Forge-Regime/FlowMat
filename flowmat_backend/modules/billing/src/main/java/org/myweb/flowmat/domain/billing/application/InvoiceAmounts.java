package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Invoice amounts in whole won (docs/architecture/adr/ADR-056-sales-invoices.md decision 4): a line's supply amount is quantity
 * times unit price rounded half up to the won; the tax is 10% of the supply total, cut to the won, for a taxable invoice and 0
 * for a zero-rated or exempt one.
 */
public final class InvoiceAmounts {
    public static final String TAXABLE = "taxable";
    public static final Set<String> TAX_TYPES = Set.of(TAXABLE, "zero_rated", "exempt");
    private static final BigDecimal RATE = new BigDecimal("0.1");

    private InvoiceAmounts() {
    }

    public static BigDecimal lineSupply(BigDecimal quantity, BigDecimal unitPrice) {
        return quantity.multiply(unitPrice).setScale(0, RoundingMode.HALF_UP);
    }

    public static BigDecimal supply(List<BigDecimal> lineSupplies) {
        return lineSupplies.stream().reduce(BigDecimal.ZERO, BigDecimal::add).setScale(0, RoundingMode.UNNECESSARY);
    }

    public static BigDecimal tax(String taxType, BigDecimal supply) {
        return TAXABLE.equals(taxType) ? supply.multiply(RATE).setScale(0, RoundingMode.DOWN) : BigDecimal.ZERO;
    }

    /** The tax type as stored, or null when it is not one. */
    public static String taxType(String typed) {
        String type = typed == null ? null : typed.trim().toLowerCase(Locale.ROOT);
        return type != null && TAX_TYPES.contains(type) ? type : null;
    }
}
