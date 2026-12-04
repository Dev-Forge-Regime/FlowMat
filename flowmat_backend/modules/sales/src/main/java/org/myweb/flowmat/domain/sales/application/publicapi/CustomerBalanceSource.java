package org.myweb.flowmat.domain.sales.application.publicapi;

import java.math.BigDecimal;

/**
 * A module that knows what a customer owes, such as billing (docs/architecture/adr/ADR-071-credit-limit.md decision 2): its open
 * invoice balances and what was shipped but is on no invoice yet, tax included, in whole won. Sales adds its unshipped orders and
 * checks the customer's credit limit when a quote is confirmed, so it does not depend on billing.
 */
public interface CustomerBalanceSource {

    /** What the customer owes and will be invoiced for what was already shipped, in whole won; 0 when nothing. */
    BigDecimal owed(String projectId, String partnerId);
}
