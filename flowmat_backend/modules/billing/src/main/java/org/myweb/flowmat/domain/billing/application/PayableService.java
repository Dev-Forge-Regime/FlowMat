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
import org.myweb.flowmat.domain.billing.api.dto.response.PayableResponse;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPayment;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPaymentAllocation;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseInvoice;
import org.myweb.flowmat.domain.billing.repository.SupplierPaymentRepository;
import org.myweb.flowmat.domain.billing.repository.SupplierPaymentAllocationRepository;
import org.myweb.flowmat.domain.billing.repository.PurchaseInvoiceRepository;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * What is owed to each supplier (docs/architecture/adr/ADR-058-purchase-invoices.md decision 6): recorded purchase invoices less the
 * live allocations on them, aged by days past due on a date, and money paid that is on no invoice yet.
 */
@Service
@RequiredArgsConstructor
public class PayableService {
    private final PurchaseInvoiceRepository invoices;
    private final SupplierPaymentAllocationRepository allocations;
    private final SupplierPaymentRepository payments;
    private final PartnerQuery partners;
    private final PurchaseCredits credits;
    private final ProjectCalendarQuery calendar;
    private final ProjectAccess access;

    /** One row per supplier with a balance or unapplied money, the largest balance first; asOf is the project's today when not given. */
    @Transactional(readOnly = true)
    public List<PayableResponse> payables(String projectId, LocalDate asOf) {
        if (projectId == null || projectId.isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        String project = projectId.trim();
        access.requireProjectReadAccess(project);
        LocalDate on = asOf == null ? calendar.today(project) : asOf;
        List<PurchaseInvoice> recordedInvoices = invoices.findAllByProjectId(project).stream()
            .filter(one -> PurchaseInvoice.RECORDED.equals(one.getStatus())).toList();
        List<SupplierPaymentAllocation> live = allocations.findAllByProjectIdAndReleasedAtIsNull(project);
        Map<String, BigDecimal> paidOf = live.stream().collect(Collectors.groupingBy(SupplierPaymentAllocation::getInvoiceId,
            Collectors.reducing(BigDecimal.ZERO, SupplierPaymentAllocation::getAmount, BigDecimal::add)));
        Map<String, BigDecimal> allocatedOf = live.stream().collect(Collectors.groupingBy(SupplierPaymentAllocation::getPaymentId,
            Collectors.reducing(BigDecimal.ZERO, SupplierPaymentAllocation::getAmount, BigDecimal::add)));
        List<SupplierPayment> recorded = payments.findAllByProjectId(project).stream()
            .filter(one -> SupplierPayment.RECORDED.equals(one.getStatus())).toList();

        Map<String, BigDecimal> creditedOf = credits.byInvoice(recordedInvoices.stream().map(PurchaseInvoice::getInvoiceId).toList());
        Map<String, BigDecimal> refundedOf = credits.refundedByPayment(recorded.stream().map(SupplierPayment::getPaymentId).toList());
        Map<String, Row> rows = new HashMap<>();
        for (PurchaseInvoice invoice : recordedInvoices) {
            Row row = rows.computeIfAbsent(invoice.getPartnerId(), id -> new Row(invoice.getPartnerName()));
            BigDecimal paid = paidOf.getOrDefault(invoice.getInvoiceId(), BigDecimal.ZERO);
            // Bought is what was billed less what the supplier's credit notes took back (ADR-107).
            BigDecimal bought = invoice.getTotalAmount().subtract(creditedOf.getOrDefault(invoice.getInvoiceId(), BigDecimal.ZERO));
            BigDecimal balance = bought.subtract(paid);
            row.invoiced = row.invoiced.add(bought);
            row.paid = row.paid.add(paid);
            if (balance.signum() > 0) {
                row.aged[Allocations.bucket(invoice.getDueDate(), on)] = row.aged[Allocations.bucket(invoice.getDueDate(), on)].add(balance);
                row.open++;
                if (row.oldestDue == null || invoice.getDueDate().isBefore(row.oldestDue)) {
                    row.oldestDue = invoice.getDueDate();
                }
            }
        }
        for (SupplierPayment payment : recorded) {
            Row row = rows.computeIfAbsent(payment.getPartnerId(), id -> new Row(payment.getPartnerName()));
            row.unapplied = row.unapplied.add(payment.getAmount().subtract(allocatedOf.getOrDefault(payment.getPaymentId(), BigDecimal.ZERO))
                .subtract(refundedOf.getOrDefault(payment.getPaymentId(), BigDecimal.ZERO)));
        }
        Set<String> ids = new LinkedHashSet<>(rows.keySet());
        Map<String, String> names = ids.isEmpty() ? Map.of() : partners.list(project).stream()
            .filter(one -> ids.contains(one.partnerId()))
            .collect(Collectors.toMap(PartnerView::partnerId, PartnerView::partnerName));
        List<PayableResponse> found = new ArrayList<>();
        rows.forEach((partnerId, row) -> {
            BigDecimal balance = row.invoiced.subtract(row.paid);
            if (balance.signum() == 0 && row.unapplied.signum() == 0) {
                return;
            }
            found.add(new PayableResponse(partnerId, names.getOrDefault(partnerId, row.name), row.invoiced, row.paid, balance,
                row.unapplied, row.aged[0], row.aged[1], row.aged[2], row.aged[3], row.aged[4], row.open, row.oldestDue));
        });
        found.sort(Comparator.comparing(PayableResponse::balance).reversed().thenComparing(PayableResponse::partnerName));
        return found;
    }

    private static final class Row {
        private final String name;
        private BigDecimal invoiced = BigDecimal.ZERO;
        private BigDecimal paid = BigDecimal.ZERO;
        private BigDecimal unapplied = BigDecimal.ZERO;
        private final BigDecimal[] aged = {BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO};
        private int open;
        private LocalDate oldestDue;

        private Row(String name) {
            this.name = name;
        }
    }
}
