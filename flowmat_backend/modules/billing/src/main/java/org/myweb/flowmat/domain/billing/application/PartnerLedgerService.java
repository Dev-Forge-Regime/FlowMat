package org.myweb.flowmat.domain.billing.application;

import org.myweb.flowmat.domain.billing.domain.entity.SupplierRefund;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseCreditNote;
import org.myweb.flowmat.domain.billing.repository.SupplierRefundRepository;
import org.myweb.flowmat.domain.billing.repository.PurchaseCreditNoteRepository;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.response.CreditOptionResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.PartnerLedgerResponse;
import org.myweb.flowmat.domain.billing.domain.entity.CustomerPayment;
import org.myweb.flowmat.domain.billing.domain.entity.CustomerRefund;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseInvoice;
import org.myweb.flowmat.domain.billing.domain.entity.SalesCreditNote;
import org.myweb.flowmat.domain.billing.domain.entity.SalesInvoice;
import org.myweb.flowmat.domain.billing.domain.entity.SalesWriteOff;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPayment;
import org.myweb.flowmat.domain.billing.repository.CustomerPaymentRepository;
import org.myweb.flowmat.domain.billing.repository.CustomerRefundRepository;
import org.myweb.flowmat.domain.billing.repository.PurchaseInvoiceRepository;
import org.myweb.flowmat.domain.billing.repository.SalesCreditNoteRepository;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.billing.repository.SalesWriteOffRepository;
import org.myweb.flowmat.domain.billing.repository.SupplierPaymentRepository;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/**
 * One partner's account (docs/architecture/adr/ADR-099-partner-ledger.md), read from the documents as they are; nothing is
 * stored. Every document is an entry on its own date, and a cancelled one has a second entry that takes it back on the day it was
 * cancelled, so cancelling something never changes what an earlier period came to.
 */
@Service
@RequiredArgsConstructor
public class PartnerLedgerService {
    static final String RECEIVABLE = "receivable";
    static final String PAYABLE = "payable";

    private final SalesInvoiceRepository invoices;
    private final SalesCreditNoteRepository creditNotes;
    private final SalesWriteOffRepository writeOffs;
    private final CustomerPaymentRepository payments;
    private final CustomerRefundRepository refunds;
    private final PurchaseInvoiceRepository purchaseInvoices;
    private final SupplierPaymentRepository supplierPayments;
    private final PurchaseCreditNoteRepository purchaseCreditNotes;
    private final SupplierRefundRepository supplierRefunds;
    private final ReceivableService receivables;
    private final PayableService payables;
    private final ReturnCredits returnCredits;
    private final PartnerQuery partners;
    private final ProjectCalendarQuery calendar;
    private final ProjectAccess access;

    /** The entries from {@code from} to {@code to}, both days counted; no {@code from} starts at the beginning. */
    // One snapshot, so the entries and the aging's numbers are of the same moment.
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public PartnerLedgerResponse ledger(String projectId, String partnerId, String side, LocalDate from, LocalDate to) {
        if (projectId == null || projectId.isBlank()) {
            throw bad("projectId is required.");
        }
        String project = projectId.trim();
        access.requireProjectReadAccess(project);
        if (partnerId == null || partnerId.isBlank()) {
            throw bad("partnerId is required.");
        }
        if (!RECEIVABLE.equals(side) && !PAYABLE.equals(side)) {
            throw bad("side is receivable or payable.");
        }
        LocalDate until = to == null ? calendar.today(project) : to;
        if (from != null && until.isBefore(from)) {
            throw bad("to cannot be before from.");
        }
        PartnerView partner = partners.find(project, partnerId.trim()).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        List<Change> changes = RECEIVABLE.equals(side) ? received(project, partner.partnerId()) : owed(project, partner.partnerId());
        changes.sort(Comparator.comparing(Change::date).thenComparing(Change::at).thenComparing(Change::number, DocumentNumbers.ORDER)
            .thenComparing(Change::cancellation));

        BigDecimal balance = BigDecimal.ZERO;
        BigDecimal opening = BigDecimal.ZERO;
        BigDecimal closing = BigDecimal.ZERO;
        List<PartnerLedgerResponse.Entry> entries = new ArrayList<>();
        for (Change change : changes) {
            balance = balance.add(change.amount());
            if (from != null && change.date().isBefore(from)) {
                opening = balance;
                closing = balance;
            } else if (!change.date().isAfter(until)) {
                closing = balance;
                entries.add(new PartnerLedgerResponse.Entry(change.date(), change.kind(), change.number(), change.related(),
                    change.cancellation(), change.cancelled(), change.amount().max(BigDecimal.ZERO),
                    change.amount().negate().max(BigDecimal.ZERO), balance));
            }
        }
        return new PartnerLedgerResponse(project, partner.partnerId(), partner.partnerName(), side, from, until, opening, entries,
            closing, current(project, partner, side, balance));
    }

    /** What the account comes to now, and the aging's split of it. */
    private PartnerLedgerResponse.Current current(String project, PartnerView partner, String side, BigDecimal balance) {
        BigDecimal open = BigDecimal.ZERO;
        BigDecimal unapplied = BigDecimal.ZERO;
        BigDecimal credit = BigDecimal.ZERO;
        if (RECEIVABLE.equals(side)) {
            for (var row : receivables.receivables(project, null)) {
                if (row.partnerId().equals(partner.partnerId())) {
                    open = row.balance();
                    unapplied = row.unapplied();
                }
            }
        } else {
            for (var row : payables.payables(project, null)) {
                if (row.partnerId().equals(partner.partnerId())) {
                    open = row.balance();
                    unapplied = row.unapplied();
                }
            }
            if (partner.supplier()) {
                credit = returnCredits.options(project, partner.partnerId()).stream().map(CreditOptionResponse::leftAmount)
                    .reduce(BigDecimal.ZERO, BigDecimal::add);
            }
        }
        return new PartnerLedgerResponse.Current(balance, open, unapplied, credit);
    }

    /** One entry before it has a balance; amount above zero raises what is owed. */
    private record Change(LocalDate date, OffsetDateTime at, String kind, String number, String related, boolean cancellation,
                          boolean cancelled, BigDecimal amount) {
    }

    /** Adds a document's entry and, when it is cancelled, the one that takes it back. */
    private void add(List<Change> into, String project, LocalDate date, OffsetDateTime createdAt, String kind, String number,
                     String related, BigDecimal amount, boolean cancelled, OffsetDateTime cancelledAt) {
        into.add(new Change(date, createdAt, kind, number, related, false, cancelled, amount));
        if (cancelled) {
            // Never ahead of what it takes back: a document dated later than the day it was cancelled is taken back on its date.
            LocalDate on = calendar.date(project, cancelledAt.toInstant());
            into.add(new Change(on.isBefore(date) ? date : on, cancelledAt, kind, number, related, true, false, amount.negate()));
        }
    }

    private List<Change> received(String project, String partnerId) {
        List<Change> found = new ArrayList<>();
        Map<String, String> invoiceNumbers = invoices.findAllByProjectId(project).stream()
            .collect(Collectors.toMap(SalesInvoice::getInvoiceId, SalesInvoice::getInvoiceNumber));
        for (SalesInvoice one : invoices.findAllByProjectId(project)) {
            if (one.getPartnerId().equals(partnerId)) {
                add(found, project, one.getIssueDate(), one.getCreatedAt(), "invoice", one.getInvoiceNumber(), null,
                    one.getTotalAmount(), SalesInvoice.CANCELLED.equals(one.getStatus()), one.getCancelledAt());
            }
        }
        for (SalesCreditNote one : creditNotes.findAllByProjectId(project)) {
            if (one.getPartnerId().equals(partnerId)) {
                add(found, project, one.getIssueDate(), one.getCreatedAt(), "credit_note", one.getCreditNumber(),
                    invoiceNumbers.get(one.getInvoiceId()), one.getTotalAmount().negate(), !one.issued(), one.getCancelledAt());
            }
        }
        for (SalesWriteOff one : writeOffs.findAllByProjectId(project)) {
            if (one.getPartnerId().equals(partnerId)) {
                add(found, project, one.getWrittenOffOn(), one.getCreatedAt(), "write_off", one.getWriteOffNumber(),
                    invoiceNumbers.get(one.getInvoiceId()), one.getAmount().negate(), !one.issued(), one.getCancelledAt());
            }
        }
        Map<String, CustomerPayment> theirs = payments.findAllByProjectId(project).stream()
            .filter(one -> one.getPartnerId().equals(partnerId))
            .collect(Collectors.toMap(CustomerPayment::getPaymentId, Function.identity()));
        theirs.values().forEach(one -> add(found, project, one.getReceivedOn(), one.getCreatedAt(), "payment", one.getPaymentNumber(),
            null, one.getAmount().negate(), CustomerPayment.CANCELLED.equals(one.getStatus()), one.getCancelledAt()));
        for (CustomerRefund one : refunds.findAllByProjectId(project)) {
            if (one.getPartnerId().equals(partnerId)) {
                CustomerPayment of = theirs.get(one.getPaymentId());
                add(found, project, one.getRefundedOn(), one.getCreatedAt(), "refund", one.getRefundNumber(),
                    of == null ? null : of.getPaymentNumber(), one.getAmount(), !one.issued(), one.getCancelledAt());
            }
        }
        return found;
    }

    private List<Change> owed(String project, String partnerId) {
        List<Change> found = new ArrayList<>();
        for (PurchaseInvoice one : purchaseInvoices.findAllByProjectId(project)) {
            if (one.getPartnerId().equals(partnerId)) {
                add(found, project, one.getIssueDate(), one.getCreatedAt(), "purchase_invoice", one.getInvoiceNumber(),
                    one.getSupplierInvoiceNumber(), one.getTotalAmount(), PurchaseInvoice.CANCELLED.equals(one.getStatus()),
                    one.getCancelledAt());
            }
        }
        Map<String, String> invoiceNumbers = purchaseInvoices.findAllByProjectId(project).stream()
            .collect(Collectors.toMap(PurchaseInvoice::getInvoiceId, PurchaseInvoice::getInvoiceNumber));
        for (PurchaseCreditNote one : purchaseCreditNotes.findAllByProjectId(project)) {
            if (one.getPartnerId().equals(partnerId)) {
                add(found, project, one.getIssueDate(), one.getCreatedAt(), "purchase_credit_note", one.getCreditNumber(),
                    invoiceNumbers.get(one.getInvoiceId()), one.getTotalAmount().negate(), !one.recorded(), one.getCancelledAt());
            }
        }
        Map<String, String> paymentNumbers = supplierPayments.findAllByProjectId(project).stream()
            .collect(Collectors.toMap(SupplierPayment::getPaymentId, SupplierPayment::getPaymentNumber));
        for (SupplierRefund one : supplierRefunds.findAllByProjectId(project)) {
            if (one.getPartnerId().equals(partnerId)) {
                add(found, project, one.getRefundedOn(), one.getCreatedAt(), "supplier_refund", one.getRefundNumber(),
                    paymentNumbers.get(one.getPaymentId()), one.getAmount(), !one.recorded(), one.getCancelledAt());
            }
        }
        for (SupplierPayment one : supplierPayments.findAllByProjectId(project)) {
            if (one.getPartnerId().equals(partnerId)) {
                add(found, project, one.getPaidOn(), one.getCreatedAt(),
                    "offset".equals(one.getMethod()) ? "offset" : "supplier_payment", one.getPaymentNumber(), null,
                    one.getAmount().negate(), SupplierPayment.CANCELLED.equals(one.getStatus()), one.getCancelledAt());
            }
        }
        return found;
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
