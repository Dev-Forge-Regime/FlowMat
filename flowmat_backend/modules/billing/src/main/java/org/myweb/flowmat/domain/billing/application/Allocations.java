package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import org.myweb.flowmat.global.util.DocumentNumbers;

/**
 * How a payment is spread over a customer's open invoices (docs/architecture/adr/ADR-057-customer-payments.md decision 3) and how a
 * balance ages (decision 5). Amounts are whole won.
 */
public final class Allocations {
    /** The most a payment can be: under numeric(18,0) with room for sums. */
    public static final BigDecimal MAX_AMOUNT = new BigDecimal("999999999999999");

    private Allocations() {
    }

    /** An invoice with something left to pay. */
    public record Open(String invoiceId, String invoiceNumber, LocalDate dueDate, BigDecimal balance) {
    }

    /** What goes on one invoice. */
    public record Share(String invoiceId, BigDecimal amount) {
    }

    /** Fills the invoices that fall due first, then by number, until the money runs out; invoices with nothing left are skipped. */
    public static List<Share> fill(List<Open> open, BigDecimal amount) {
        List<Open> ordered = open.stream()
            .sorted(Comparator.comparing(Open::dueDate).thenComparing(Open::invoiceNumber, DocumentNumbers.ORDER))
            .toList();
        List<Share> shares = new ArrayList<>();
        BigDecimal left = amount;
        for (Open one : ordered) {
            if (left.signum() <= 0) {
                break;
            }
            if (one.balance().signum() <= 0) {
                continue;
            }
            BigDecimal share = one.balance().min(left);
            shares.add(new Share(one.invoiceId(), share));
            left = left.subtract(share);
        }
        return shares;
    }

    /** The amount as whole won when it is one, more than 0 and at most {@link #MAX_AMOUNT}; null otherwise. */
    public static BigDecimal won(BigDecimal amount) {
        if (amount == null || amount.signum() <= 0 || amount.compareTo(MAX_AMOUNT) > 0) {
            return null;
        }
        BigDecimal whole = amount.setScale(0, RoundingMode.DOWN);
        return whole.compareTo(amount) == 0 ? whole : null;
    }

    /** The aging bucket of a balance due on dueDate, seen on asOf: 0 not due, 1 for 1-30 days late, 2 for 31-60, 3 for 61-90, 4 beyond. */
    public static int bucket(LocalDate dueDate, LocalDate asOf) {
        long late = java.time.temporal.ChronoUnit.DAYS.between(dueDate, asOf);
        if (late <= 0) {
            return 0;
        }
        if (late <= 30) {
            return 1;
        }
        if (late <= 60) {
            return 2;
        }
        return late <= 90 ? 3 : 4;
    }
}
