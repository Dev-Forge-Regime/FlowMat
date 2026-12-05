package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.response.ReceivableResponse;
import org.myweb.flowmat.domain.billing.domain.entity.CustomerPayment;
import org.myweb.flowmat.domain.billing.domain.entity.PaymentAllocation;
import org.myweb.flowmat.domain.billing.domain.entity.SalesInvoice;
import org.myweb.flowmat.domain.billing.repository.CustomerPaymentRepository;
import org.myweb.flowmat.domain.billing.repository.PaymentAllocationRepository;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * What each customer owes (docs/architecture/adr/ADR-057-customer-payments.md decision 5): issued invoices less the live allocations
 * and issued credit notes on them (ADR-070), aged by days past due on a date, and money received that is on no invoice yet.
 */
@Service
@RequiredArgsConstructor
public class ReceivableService {
    private final SalesInvoiceRepository invoices;
    private final PaymentAllocationRepository allocations;
    private final CustomerPaymentRepository payments;
    private final InvoiceCredits credits;
    private final PaymentRefunds refunds;
    private final PartnerQuery partners;
    private final ProjectCalendarQuery calendar;
    private final ProjectAccess access;

    /** One row per customer with a balance or unapplied money, the largest balance first; asOf is the project's today when not given. */
    @Transactional(readOnly = true)
    public List<ReceivableResponse> receivables(String projectId, LocalDate asOf) {
        if (projectId == null || projectId.isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        String project = projectId.trim();
        access.requireProjectReadAccess(project);
        LocalDate on = asOf == null ? calendar.today(project) : asOf;
        List<SalesInvoice> issued = invoices.findAllByProjectId(project).stream()
            .filter(one -> SalesInvoice.ISSUED.equals(one.getStatus())).toList();
        List<PaymentAllocation> live = allocations.findAllByProjectIdAndReleasedAtIsNull(project);
        Map<String, BigDecimal> paidOf = live.stream().collect(Collectors.groupingBy(PaymentAllocation::getInvoiceId,
            Collectors.reducing(BigDecimal.ZERO, PaymentAllocation::getAmount, BigDecimal::add)));
        Map<String, BigDecimal> allocatedOf = live.stream().collect(Collectors.groupingBy(PaymentAllocation::getPaymentId,
            Collectors.reducing(BigDecimal.ZERO, PaymentAllocation::getAmount, BigDecimal::add)));
        Map<String, BigDecimal> creditedOf = credits.byInvoice(issued.stream().map(SalesInvoice::getInvoiceId).toList());
        List<CustomerPayment> recorded = payments.findAllByProjectId(project).stream()
            .filter(one -> CustomerPayment.RECORDED.equals(one.getStatus())).toList();
        Map<String, BigDecimal> refundedOf = refunds.byPayment(recorded.stream().map(CustomerPayment::getPaymentId).toList());

        Map<String, Row> rows = new HashMap<>();
        for (SalesInvoice invoice : issued) {
            Row row = rows.computeIfAbsent(invoice.getPartnerId(), id -> new Row(invoice.getPartnerName()));
            BigDecimal paid = paidOf.getOrDefault(invoice.getInvoiceId(), BigDecimal.ZERO);
            BigDecimal credited = creditedOf.getOrDefault(invoice.getInvoiceId(), BigDecimal.ZERO);
            BigDecimal balance = invoice.getTotalAmount().subtract(paid).subtract(credited);
            // What a credit note took off is not invoiced any more (ADR-070 decision 4).
            row.invoiced = row.invoiced.add(invoice.getTotalAmount()).subtract(credited);
            row.received = row.received.add(paid);
            if (balance.signum() > 0) {
                row.aged[Allocations.bucket(invoice.getDueDate(), on)] = row.aged[Allocations.bucket(invoice.getDueDate(), on)].add(balance);
                row.open++;
                if (row.oldestDue == null || invoice.getDueDate().isBefore(row.oldestDue)) {
                    row.oldestDue = invoice.getDueDate();
                }
            }
        }
        for (CustomerPayment payment : recorded) {
            Row row = rows.computeIfAbsent(payment.getPartnerId(), id -> new Row(payment.getPartnerName()));
            row.unapplied = row.unapplied.add(payment.getAmount().subtract(allocatedOf.getOrDefault(payment.getPaymentId(), BigDecimal.ZERO))
                .subtract(refundedOf.getOrDefault(payment.getPaymentId(), BigDecimal.ZERO)));
        }
        Set<String> ids = new LinkedHashSet<>(rows.keySet());
        Map<String, String> names = ids.isEmpty() ? Map.of() : partners.list(project).stream()
            .filter(one -> ids.contains(one.partnerId()))
            .collect(Collectors.toMap(PartnerView::partnerId, PartnerView::partnerName));
        List<ReceivableResponse> found = new ArrayList<>();
        rows.forEach((partnerId, row) -> {
            BigDecimal balance = row.invoiced.subtract(row.received);
            if (balance.signum() == 0 && row.unapplied.signum() == 0) {
                return;
            }
            found.add(new ReceivableResponse(partnerId, names.getOrDefault(partnerId, row.name), row.invoiced, row.received, balance,
                row.unapplied, row.aged[0], row.aged[1], row.aged[2], row.aged[3], row.aged[4], row.open, row.oldestDue));
        });
        found.sort(Comparator.comparing(ReceivableResponse::balance).reversed().thenComparing(ReceivableResponse::partnerName));
        return found;
    }

    private static final class Row {
        private final String name;
        private BigDecimal invoiced = BigDecimal.ZERO;
        private BigDecimal received = BigDecimal.ZERO;
        private BigDecimal unapplied = BigDecimal.ZERO;
        private final BigDecimal[] aged = {BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO};
        private int open;
        private LocalDate oldestDue;

        private Row(String name) {
            this.name = name;
        }
    }
}
