package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** Money that came in and went out, both days included (ADR-122 decision 5); no balance, as none is kept. */
public record CashBookResponse(LocalDate from, LocalDate to, BigDecimal moneyIn, BigDecimal moneyOut, List<MethodTotal> methods,
                               List<Entry> entries) {

    public record MethodTotal(String method, BigDecimal moneyIn, BigDecimal moneyOut) {
    }

    /**
     * @param kind     payment, refund, supplier_payment, supplier_refund or expense
     * @param who      the partner, or whom an expense was paid to
     * @param category of an expense only
     */
    public record Entry(LocalDate date, String kind, String number, String who, String category, String method, BigDecimal moneyIn,
                        BigDecimal moneyOut) {
    }
}
