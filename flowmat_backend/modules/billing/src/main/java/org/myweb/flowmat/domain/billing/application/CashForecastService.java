package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.response.CashForecastResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.CashForecastResponse.Flow;
import org.myweb.flowmat.domain.billing.api.dto.response.CashForecastResponse.Week;
import org.myweb.flowmat.domain.billing.api.dto.response.PayableResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.ReceivableResponse;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.domain.purchasing.application.publicapi.OpenPurchaseQuery;
import org.myweb.flowmat.domain.sales.application.publicapi.SalesDueQuery;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Money expected in and out by week (docs/architecture/adr/ADR-112-cash-forecast.md). Each won is counted once: an invoice by its
 * balance, then what is shipped or received and not invoiced, then what is ordered and not shipped or received. Worked out when
 * read, never kept.
 */
@Service
@RequiredArgsConstructor
public class CashForecastService {
    static final int WEEKS = 8;
    static final int MAX_WEEKS = 26;
    /** What is not invoiced yet is taken as taxable, as the credit limit does (ADR-071). */
    private static final BigDecimal WITH_TAX = new BigDecimal("1.1");

    private final InvoiceSearchService invoices;
    private final ReceivableService receivables;
    private final PayableService payables;
    private final UninvoicedShipments uninvoiced;
    private final UnbilledReceiptService unbilled;
    private final SalesDueQuery sales;
    private final OpenPurchaseQuery purchases;
    private final PartnerQuery partners;
    private final PlannedExpenses planned;
    private final ProjectCalendarQuery calendar;
    private final ProjectAccess access;

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public CashForecastResponse forecast(String projectId, Integer weeks) {
        if (projectId == null || projectId.isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        int count = weeks == null ? WEEKS : weeks;
        if (count < 1 || count > MAX_WEEKS) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "weeks is 1 to " + MAX_WEEKS + ".");
        }
        String project = projectId.trim();
        access.requireProjectReadAccess(project);
        LocalDate today = calendar.today(project);
        Map<String, Integer> terms = partners.paymentTermsDays(project);
        Plan plan = new Plan(today, count);

        invoices.openSales(project, null).forEach(one -> plan.on(one.dueDate()).invoicedIn(one.balance()));
        invoices.openPurchase(project, null).forEach(one -> plan.on(one.dueDate()).invoicedOut(one.balance()));
        // Not invoiced yet: the earliest it can be is today, and it is due after the partner's terms.
        uninvoiced.find(project).forEach(one ->
            plan.on(today.plusDays(termsOf(terms, one.shipment().partnerId()))).estimatedIn(one.supply()));
        sales.ordersLeft(project).forEach(one -> plan.after(one.dueDate(), termsOf(terms, one.partnerId())).estimatedIn(one.value()));
        int unpriced = 0;
        for (var supplier : unbilled.unbilled(project, null)) {
            plan.on(today.plusDays(termsOf(terms, supplier.partnerId()))).estimatedOut(supplier.supplyAmount());
            unpriced += supplier.unpricedCount();
        }
        Map<String, String> byName = partners.list(project).stream()
            .collect(Collectors.toMap(one -> key(one.partnerName()), PartnerView::partnerId, (first, second) -> first));
        for (var line : purchases.openLines(project)) {
            if (line.value() == null) {
                unpriced++;
                continue;
            }
            String supplier = line.supplierId() != null ? line.supplierId() : byName.get(key(line.supplierName()));
            plan.after(line.expectedDate(), termsOf(terms, supplier)).estimatedOut(line.value());
        }
        // Salaries may be among them: only who may write expenses sees what is planned (ADR-122 decision 2).
        boolean plansLeftOut = "viewer".equalsIgnoreCase(access.resolveCurrentUserRole(project));
        if (!plansLeftOut) {
            // A plan goes on, so only what falls in the weeks is counted, and a day that has passed is past due.
            LocalDate last = today.plusDays(7L * count - 1);
            planned.unwritten(project, today, last).values().stream().flatMap(List::stream).filter(one -> !one.dueOn().isAfter(last))
                .forEach(one -> plan.on(one.dueOn()).plannedOut(one.amount()));
        }
        return new CashForecastResponse(today, plan.overdue.flow(),
            IntStream.range(0, count).mapToObj(at -> new Week(today.plusDays(7L * at), today.plusDays(7L * at + 6), plan.weeks.get(at).flow()))
                .toList(),
            plan.later.flow(), plan.undated.flow(),
            receivables.receivables(project, null).stream().map(ReceivableResponse::unapplied).reduce(BigDecimal.ZERO, BigDecimal::add),
            payables.payables(project, null).stream().map(PayableResponse::unapplied).reduce(BigDecimal.ZERO, BigDecimal::add), unpriced, plansLeftOut);
    }

    private static int termsOf(Map<String, Integer> terms, String partnerId) {
        return partnerId == null ? 0 : terms.getOrDefault(partnerId, 0);
    }

    private static String key(String name) {
        return name == null ? "" : name.trim().toLowerCase(Locale.ROOT);
    }

    /** The days ahead, cut into weeks from today. */
    private static final class Plan {
        private final LocalDate today;
        private final Sum overdue = new Sum();
        private final List<Sum> weeks;
        private final Sum later = new Sum();
        private final Sum undated = new Sum();

        private Plan(LocalDate today, int count) {
            this.today = today;
            this.weeks = IntStream.range(0, count).mapToObj(at -> new Sum()).toList();
        }

        private Sum on(LocalDate day) {
            if (day.isBefore(today)) {
                return overdue;
            }
            long week = ChronoUnit.DAYS.between(today, day) / 7;
            return week < weeks.size() ? weeks.get((int) week) : later;
        }

        /** Due {@code terms} days after the goods move; goods already late move today at the earliest. */
        private Sum after(LocalDate moves, int terms) {
            return moves == null ? undated : on((moves.isBefore(today) ? today : moves).plusDays(terms));
        }
    }

    private static final class Sum {
        private BigDecimal invoicedIn = BigDecimal.ZERO;
        private BigDecimal estimatedIn = BigDecimal.ZERO;
        private BigDecimal invoicedOut = BigDecimal.ZERO;
        private BigDecimal estimatedOut = BigDecimal.ZERO;
        private BigDecimal plannedOut = BigDecimal.ZERO;

        private void invoicedIn(BigDecimal amount) {
            invoicedIn = invoicedIn.add(amount);
        }

        private void estimatedIn(BigDecimal supply) {
            estimatedIn = estimatedIn.add(supply);
        }

        private void invoicedOut(BigDecimal amount) {
            invoicedOut = invoicedOut.add(amount);
        }

        private void estimatedOut(BigDecimal supply) {
            estimatedOut = estimatedOut.add(supply);
        }

        private void plannedOut(BigDecimal amount) {
            plannedOut = plannedOut.add(amount);
        }

        private Flow flow() {
            return new Flow(won(invoicedIn), won(estimatedIn.multiply(WITH_TAX)), won(invoicedOut), won(estimatedOut.multiply(WITH_TAX)),
                won(plannedOut));
        }

        private static BigDecimal won(BigDecimal amount) {
            return amount.setScale(0, RoundingMode.HALF_UP);
        }
    }
}
