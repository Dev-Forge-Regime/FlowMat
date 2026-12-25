package org.myweb.flowmat.domain.billing.repository;

import java.math.BigDecimal;
import java.time.LocalDate;

/** What was invoiced on one day. */
public interface DaySupply {
    LocalDate getDay();

    BigDecimal getSupplyAmount();
}
