package org.myweb.flowmat.domain.billing;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.billing.application.InvoiceAmounts;

/** Invoice amounts in whole won (docs/architecture/adr/ADR-056-sales-invoices.md decision 4). */
class InvoiceAmountsTest {

    @Test
    void lineSuppliesRoundHalfUpAndTheTaxIsCutToTheWon() {
        assertThat(InvoiceAmounts.lineSupply(new BigDecimal("3"), new BigDecimal("1234.5"))).isEqualByComparingTo("3704");
        assertThat(InvoiceAmounts.lineSupply(new BigDecimal("2.5"), new BigDecimal("999.99"))).isEqualByComparingTo("2500");
        assertThat(InvoiceAmounts.lineSupply(new BigDecimal("1"), new BigDecimal("0.4999"))).isEqualByComparingTo("0");
        BigDecimal supply = InvoiceAmounts.supply(List.of(new BigDecimal("3704"), new BigDecimal("2500")));
        assertThat(supply).isEqualByComparingTo("6204");
        assertThat(InvoiceAmounts.tax("taxable", supply)).isEqualByComparingTo("620");
        assertThat(InvoiceAmounts.tax("taxable", new BigDecimal("9"))).isEqualByComparingTo("0");
    }

    @Test
    void zeroRatedAndExemptInvoicesCarryNoTaxAndOtherTypesAreRefused() {
        assertThat(InvoiceAmounts.tax("zero_rated", new BigDecimal("6204"))).isEqualByComparingTo("0");
        assertThat(InvoiceAmounts.tax("exempt", new BigDecimal("6204"))).isEqualByComparingTo("0");
        assertThat(InvoiceAmounts.taxType(" Taxable ")).isEqualTo("taxable");
        assertThat(InvoiceAmounts.taxType("vat")).isNull();
        assertThat(InvoiceAmounts.taxType(null)).isNull();
    }
}
