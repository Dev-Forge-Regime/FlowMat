package org.myweb.flowmat.domain.billing.application;

import org.myweb.flowmat.global.util.DocumentNumbers;
import static org.myweb.flowmat.domain.billing.application.Fields.bad;
import static org.myweb.flowmat.domain.billing.application.Fields.conflict;
import static org.myweb.flowmat.domain.billing.application.Fields.now;
import static org.myweb.flowmat.domain.billing.application.Fields.required;
import static org.myweb.flowmat.domain.billing.application.Fields.text;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.PaymentReleaseRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.PurchaseCreditNoteRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.PurchaseCreditPreviewRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.PurchaseCreditLineResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.PurchaseCreditNoteResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.PurchaseCreditPreviewResponse;
import org.myweb.flowmat.domain.billing.domain.entity.InvoicedReceipt;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseCreditNote;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseCreditNoteCredit;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseCreditNoteLine;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseInvoice;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseInvoiceLine;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPayment;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPaymentAllocation;
import org.myweb.flowmat.domain.billing.repository.InvoicedReceiptRepository;
import org.myweb.flowmat.domain.billing.repository.PurchaseCreditNoteCreditRepository;
import org.myweb.flowmat.domain.billing.repository.PurchaseCreditNoteLineRepository;
import org.myweb.flowmat.domain.billing.repository.PurchaseCreditNoteRepository;
import org.myweb.flowmat.domain.billing.repository.PurchaseInvoiceLineRepository;
import org.myweb.flowmat.domain.billing.repository.PurchaseInvoiceRepository;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.billing.repository.SupplierPaymentAllocationRepository;
import org.myweb.flowmat.domain.billing.repository.SupplierPaymentRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.purchasing.application.publicapi.CreditView;
import org.myweb.flowmat.domain.purchasing.application.publicapi.PurchaseCreditQuery;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.util.InBatches;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * A supplier's credit notes, each taken off one recorded purchase invoice (docs/architecture/adr/ADR-107-purchase-credit-notes.md
 * decisions 1-8): whole won, at most what is left of each line and of the balance, under the project's billing lock. Cancelled,
 * never changed.
 */
@Service
@RequiredArgsConstructor
public class PurchaseCreditNoteService {
    private static final int MAX_LINES = 200;
    private static final int MAX_NOTE = 500;
    private static final int MAX_NUMBER = 50;
    private static final int MAX_REQUEST_ID = 100;

    private final PurchaseCreditNoteRepository creditNotes;
    private final PurchaseCreditNoteLineRepository creditLines;
    private final PurchaseCreditNoteCreditRepository creditUses;
    private final PurchaseInvoiceRepository invoices;
    private final PurchaseInvoiceLineRepository invoiceLines;
    private final InvoicedReceiptRepository invoiced;
    private final SupplierPaymentAllocationRepository allocations;
    private final SupplierPaymentRepository payments;
    private final SupplierPaymentService paymentService;
    private final ReturnCredits returnCredits;
    private final UnbilledCloseService closing;
    private final PurchaseCreditQuery creditQuery;
    private final SalesInvoiceRepository locks;
    private final ClosedMonths closedMonths;
    private final ProjectAccess access;
    private final IdGenerator ids;

    /** Newest number first; an invoice keeps only its own. */
    @Transactional(readOnly = true)
    public List<PurchaseCreditNoteResponse> list(String projectId, String invoiceId) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        return responses(creditNotes.findAllByProjectId(project).stream()
            .filter(one -> invoiceId == null || invoiceId.isBlank() || invoiceId.trim().equals(one.getInvoiceId()))
            .sorted(Comparator.comparing(PurchaseCreditNote::getCreditNumber, DocumentNumbers.ORDER).reversed())
            .toList());
    }

    /** The invoice's lines, with what recorded credit notes already took off each. */
    @Transactional(readOnly = true)
    public List<PurchaseCreditLineResponse> creditLines(String invoiceId) {
        PurchaseInvoice invoice = invoices.findById(required(invoiceId, "invoiceId"))
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectReadAccess(invoice.getProjectId());
        if (!PurchaseInvoice.RECORDED.equals(invoice.getStatus())) {
            return List.of();
        }
        Map<String, BigDecimal> taken = takenByLine(recorded(invoice.getInvoiceId()));
        return invoiceLines.findAllByInvoiceIdIn(List.of(invoice.getInvoiceId())).stream()
            .sorted(Comparator.comparingInt(PurchaseInvoiceLine::getLineNo))
            .map(line -> {
                BigDecimal off = taken.getOrDefault(line.getLineId(), BigDecimal.ZERO);
                return new PurchaseCreditLineResponse(line.getLineId(), line.getLineNo(), line.getOrderNumber(), line.getItemCode(),
                    line.getItemName(), line.getUnitCode(), line.getQuantity(), line.getUnitPrice(), line.getSupplyAmount(), off,
                    line.getSupplyAmount().subtract(off));
            }).toList();
    }

    /** What a credit note for these lines would come to, and which payments it would take off the invoice (decision 4). */
    @Transactional(readOnly = true)
    public PurchaseCreditPreviewResponse preview(PurchaseCreditPreviewRequest request) {
        String invoiceId = required(request == null ? null : request.invoiceId(), "invoiceId");
        PurchaseInvoice invoice = invoices.findById(invoiceId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectReadAccess(invoice.getProjectId());
        requireRecorded(invoice);
        Draft draft = draft(invoice, request.lines());
        BigDecimal owed = draft.owed();
        BigDecimal shortfall = draft.total().subtract(owed).max(BigDecimal.ZERO);
        Map<String, BigDecimal> on = allocations.findAllByInvoiceIdInAndReleasedAtIsNull(List.of(invoiceId)).stream()
            .collect(Collectors.groupingBy(SupplierPaymentAllocation::getPaymentId,
                Collectors.reducing(BigDecimal.ZERO, SupplierPaymentAllocation::getAmount, BigDecimal::add)));
        List<SupplierPayment> latest = payments.findAllById(on.keySet()).stream()
            .sorted(Comparator.comparing(SupplierPayment::getPaidOn)
                .thenComparing(SupplierPayment::getPaymentNumber, DocumentNumbers.ORDER).reversed())
            .toList();
        List<PurchaseCreditPreviewResponse.Release> plan = new ArrayList<>();
        BigDecimal left = shortfall;
        for (SupplierPayment payment : latest) {
            if (left.signum() <= 0) {
                break;
            }
            BigDecimal there = on.get(payment.getPaymentId());
            BigDecimal amount = there.min(left);
            plan.add(new PurchaseCreditPreviewResponse.Release(payment.getPaymentId(), payment.getPaymentNumber(), payment.getPaidOn(),
                there, amount));
            left = left.subtract(amount);
        }
        return new PurchaseCreditPreviewResponse(draft.supply(), draft.tax(), draft.total(), owed, shortfall, draft.wholeInvoice(), plan);
    }

    /** Records a credit note. The same request id answers the one it already recorded. */
    @Transactional
    public PurchaseCreditNoteResponse record(PurchaseCreditNoteRequest request) {
        if (request == null) {
            throw bad("Send the credit note.");
        }
        String invoiceId = required(request.invoiceId(), "invoiceId");
        String projectId = invoices.projectOf(invoiceId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(projectId);
        String requestId = text(required(request.requestId(), "requestId"), "requestId", MAX_REQUEST_ID);
        locks.lockKey(BillingLock.of(projectId));
        PurchaseCreditNote earlier = creditNotes.findByProjectIdAndRequestId(projectId, requestId).orElse(null);
        if (earlier != null) {
            if (!earlier.getInvoiceId().equals(invoiceId)) {
                throw conflict("This request id already recorded a credit note for another invoice.");
            }
            return responses(List.of(earlier)).get(0);
        }
        PurchaseInvoice invoice = invoices.findForUpdate(invoiceId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        requireRecorded(invoice);
        if (request.issueDate() == null) {
            throw bad("issueDate is required.");
        }
        closedMonths.requireOpen(projectId, request.issueDate());
        if (request.issueDate().isBefore(invoice.getIssueDate())) {
            throw bad("issueDate cannot be before " + invoice.getInvoiceNumber() + " issued on " + invoice.getIssueDate() + ".");
        }
        String reason = text(request.reason(), "reason", MAX_NOTE);
        if (reason == null) {
            throw bad("Say why the purchase invoice is reduced.");
        }
        String number = text(request.supplierCreditNumber(), "supplierCreditNumber", MAX_NUMBER);
        if (number != null) {
            requireUnusedNumber(invoice, number);
        }
        Draft draft = draft(invoice, request.lines());
        if (request.supplierTotal() != null && request.supplierTotal().compareTo(draft.total()) != 0) {
            throw conflict("The supplier's total " + request.supplierTotal().stripTrailingZeros().toPlainString() + " is not the "
                + draft.total().toPlainString() + " these lines work out to (supply " + draft.supply().toPlainString() + ", tax "
                + draft.tax().toPlainString() + (draft.rounded() ? "; the tax takes up what rounding left on the invoice" : "")
                + "); check the amounts with the supplier.");
        }
        boolean free = Boolean.TRUE.equals(request.freeReceipts());
        if (free && !draft.wholeInvoice()) {
            throw bad("Receipts can be billed again only when every line of " + invoice.getInvoiceNumber() + " is taken off in full.");
        }

        PurchaseCreditNote note = new PurchaseCreditNote();
        note.setCreditNoteId(ids.generate());
        note.setProjectId(projectId);
        note.setInvoiceId(invoiceId);
        note.setCreditNumber(String.format(Locale.ROOT, "PCN-%04d", creditNotes.countByProjectId(projectId) + 1));
        note.setStatus(PurchaseCreditNote.RECORDED);
        note.setIssueDate(request.issueDate());
        note.setPartnerId(invoice.getPartnerId());
        note.setPartnerName(invoice.getPartnerName());
        note.setSupplierCreditNumber(number);
        note.setSupplyAmount(draft.supply());
        note.setTaxAmount(draft.tax());
        note.setTotalAmount(draft.total());
        note.setReason(reason);
        note.setFreesReceipts(free);
        note.setRequestId(requestId);
        note.setCreatedBy(access.requireCurrentUserId());
        note.setCreatedAt(now());

        release(note, request.releases(), draft.total().subtract(draft.owed()).max(BigDecimal.ZERO), invoice);
        creditNotes.saveAndFlush(note);
        List<PurchaseCreditNoteLine> lines = new ArrayList<>();
        for (Taken taken : draft.lines()) {
            PurchaseCreditNoteLine line = new PurchaseCreditNoteLine();
            line.setLineId(ids.generate());
            line.setCreditNoteId(note.getCreditNoteId());
            line.setInvoiceLineId(taken.line().getLineId());
            line.setLineNo(lines.size() + 1);
            line.setSupplyAmount(taken.amount());
            lines.add(line);
        }
        creditLines.saveAllAndFlush(lines);
        returnCredits.useByNote(note, request.credits(), draft.lines().stream().map(Taken::line).toList(),
            Boolean.TRUE.equals(request.confirmSeparate()));
        if (free) {
            invoiced.deleteAllInBatch(invoiced.findAllByInvoiceId(invoiceId));
        }
        return responses(List.of(note)).get(0);
    }

    /** Cancels a credit note, saying why; what it took is owed again. A repeat answers it as it is (decision 6). */
    @Transactional
    public PurchaseCreditNoteResponse cancel(String creditNoteId, String reasonGiven) {
        String projectId = creditNotes.projectOf(creditNoteId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(projectId);
        locks.lockKey(BillingLock.of(projectId));
        PurchaseCreditNote note = creditNotes.findById(creditNoteId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        if (!note.recorded()) {
            return responses(List.of(note)).get(0);
        }
        closedMonths.requireOpen(projectId, note.getIssueDate());
        String reason = text(reasonGiven, "reason", MAX_NOTE);
        if (reason == null) {
            throw bad("Say why the credit note is cancelled.");
        }
        // While a credit note that let the receipts go stands, nothing on the invoice is owed again: they may be billed elsewhere.
        String freeing = recorded(note.getInvoiceId()).stream()
            .filter(one -> one.isFreesReceipts() && !one.getCreditNoteId().equals(creditNoteId))
            .map(PurchaseCreditNote::getCreditNumber).findFirst().orElse(null);
        if (freeing != null) {
            throw conflict(freeing + " let this invoice's receipts be billed again; cancel " + freeing + " first.");
        }
        if (note.isFreesReceipts()) {
            billAgain(note);
        }
        OffsetDateTime at = now();
        returnCredits.releaseNote(creditNoteId, at);
        note.setStatus(PurchaseCreditNote.CANCELLED);
        note.setCancelledBy(access.requireCurrentUserId());
        note.setCancelledAt(at);
        note.setCancelReason(reason);
        creditNotes.saveAndFlush(note);
        return responses(List.of(note)).get(0);
    }

    /** Puts the receipts a cancelled credit note had let go back on its invoice (decision 5). */
    private void billAgain(PurchaseCreditNote note) {
        PurchaseInvoice invoice = invoices.findById(note.getInvoiceId()).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        List<String> receiptIds = invoiceLines.findAllByInvoiceIdIn(List.of(note.getInvoiceId())).stream()
            .map(PurchaseInvoiceLine::getReceiptId).toList();
        if (!invoiced.findAllByReceiptIdIn(receiptIds).isEmpty()) {
            throw conflict("Receipts of " + invoice.getInvoiceNumber()
                + " are on another purchase invoice now; cancel that invoice first.");
        }
        invoiced.saveAllAndFlush(receiptIds.stream().map(receiptId -> {
            InvoicedReceipt row = new InvoicedReceipt();
            row.setReceiptId(receiptId);
            row.setInvoiceId(note.getInvoiceId());
            row.setProjectId(note.getProjectId());
            return row;
        }).toList());
        closing.reopenBilled(note.getProjectId(), receiptIds, note.getCreditNoteId(), invoice.getInvoiceNumber());
    }

    /** Takes exactly what the credit note is more than is still owed off the invoice, from the payments named (ADR-092). */
    private void release(PurchaseCreditNote note, List<PurchaseCreditNoteRequest.Release> wanted, BigDecimal shortfall,
                         PurchaseInvoice invoice) {
        List<PurchaseCreditNoteRequest.Release> releases = wanted == null ? List.of() : wanted;
        Set<String> seen = new HashSet<>();
        BigDecimal sum = BigDecimal.ZERO;
        for (PurchaseCreditNoteRequest.Release one : releases) {
            BigDecimal amount = one == null ? null : Allocations.won(one.amount());
            if (amount == null || one.paymentId() == null || !seen.add(one.paymentId())) {
                throw bad("Each release names a payment once, with whole won more than 0.");
            }
            sum = sum.add(amount);
        }
        if (sum.compareTo(shortfall) != 0) {
            throw conflict(shortfall.signum() == 0
                ? "Nothing needs releasing from " + invoice.getInvoiceNumber() + "; look at the amounts again."
                : "Only " + note.getTotalAmount().subtract(shortfall).toPlainString() + " is left to pay on "
                    + invoice.getInvoiceNumber() + "; release " + shortfall.toPlainString() + " from its payments with this credit note.");
        }
        int n = 0;
        for (PurchaseCreditNoteRequest.Release one : releases) {
            paymentService.release(one.paymentId(), new PaymentReleaseRequest(invoice.getInvoiceId(), one.amount(),
                "pcn-" + note.getCreditNoteId() + "-" + ++n));
        }
    }

    private void requireUnusedNumber(PurchaseInvoice invoice, String number) {
        boolean onInvoice = invoices.findAllByProjectId(invoice.getProjectId()).stream().anyMatch(one ->
            PurchaseInvoice.RECORDED.equals(one.getStatus()) && invoice.getPartnerId().equals(one.getPartnerId())
                && number.equalsIgnoreCase(one.getSupplierInvoiceNumber()));
        boolean onNote = recorded(invoice.getInvoiceId()).stream().anyMatch(one -> number.equalsIgnoreCase(one.getSupplierCreditNumber()));
        if (onInvoice || onNote) {
            throw conflict(invoice.getPartnerName() + "'s document " + number + " is recorded already.");
        }
    }

    private static void requireRecorded(PurchaseInvoice invoice) {
        if (!PurchaseInvoice.RECORDED.equals(invoice.getStatus())) {
            throw conflict(invoice.getInvoiceNumber() + " is cancelled.");
        }
        if (invoice.isOpening()) {
            throw conflict(invoice.getInvoiceNumber() + " has no lines to credit; cancel it and enter what is owed instead.");
        }
    }

    private List<PurchaseCreditNote> recorded(String invoiceId) {
        return creditNotes.findAllByInvoiceIdInAndStatus(List.of(invoiceId), PurchaseCreditNote.RECORDED);
    }

    private Map<String, BigDecimal> takenByLine(List<PurchaseCreditNote> notes) {
        if (notes.isEmpty()) {
            return Map.of();
        }
        return creditLines.findAllByCreditNoteIdIn(notes.stream().map(PurchaseCreditNote::getCreditNoteId).toList()).stream()
            .collect(Collectors.groupingBy(PurchaseCreditNoteLine::getInvoiceLineId,
                Collectors.reducing(BigDecimal.ZERO, PurchaseCreditNoteLine::getSupplyAmount, BigDecimal::add)));
    }

    private record Taken(PurchaseInvoiceLine line, BigDecimal amount) {
    }

    /**
     * @param owed         what is still to be paid on the invoice before this credit note
     * @param wholeInvoice every line is taken off in full once this is recorded
     * @param rounded      the tax differs from a tenth rounded down
     */
    private record Draft(List<Taken> lines, BigDecimal supply, BigDecimal tax, BigDecimal total, BigDecimal owed, boolean wholeInvoice,
                         boolean rounded) {
    }

    /**
     * The lines checked against what is left of each, and the amounts (decision 2). The note that takes off the last of every line
     * takes all the tax that is left, so that no rounding stays owed; any other takes a tenth rounded down, at most what is left.
     */
    private Draft draft(PurchaseInvoice invoice, List<PurchaseCreditNoteRequest.Line> wanted) {
        if (wanted == null || wanted.isEmpty()) {
            throw bad("Choose at least one line and its amount.");
        }
        if (wanted.size() > MAX_LINES) {
            throw bad("A credit note takes at most " + MAX_LINES + " lines.");
        }
        List<PurchaseCreditNote> notes = recorded(invoice.getInvoiceId());
        Map<String, BigDecimal> taken = takenByLine(notes);
        Map<String, PurchaseInvoiceLine> lineOf = invoiceLines.findAllByInvoiceIdIn(List.of(invoice.getInvoiceId())).stream()
            .collect(Collectors.toMap(PurchaseInvoiceLine::getLineId, Function.identity()));
        List<Taken> lines = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        BigDecimal supply = BigDecimal.ZERO;
        for (PurchaseCreditNoteRequest.Line one : wanted) {
            PurchaseInvoiceLine line = one == null || one.invoiceLineId() == null ? null : lineOf.get(one.invoiceLineId());
            if (line == null) {
                throw bad("Choose lines of " + invoice.getInvoiceNumber() + ".");
            }
            if (!seen.add(line.getLineId())) {
                throw bad("Name each line once.");
            }
            BigDecimal amount = Allocations.won(one.supplyAmount());
            if (amount == null) {
                throw bad("Each amount is whole won, more than 0.");
            }
            BigDecimal left = line.getSupplyAmount().subtract(taken.getOrDefault(line.getLineId(), BigDecimal.ZERO));
            if (amount.compareTo(left) > 0) {
                throw conflict("Line " + line.getLineNo() + " of " + invoice.getInvoiceNumber() + " has " + left.toPlainString()
                    + " left to take off, less than " + amount.toPlainString() + ".");
            }
            supply = supply.add(amount);
            lines.add(new Taken(line, amount));
        }
        BigDecimal creditedSupply = InvoiceAmounts.supply(notes.stream().map(PurchaseCreditNote::getSupplyAmount).toList());
        BigDecimal creditedTax = InvoiceAmounts.supply(notes.stream().map(PurchaseCreditNote::getTaxAmount).toList());
        boolean whole = creditedSupply.add(supply).compareTo(invoice.getSupplyAmount()) == 0;
        BigDecimal taxLeft = invoice.getTaxAmount().subtract(creditedTax).max(BigDecimal.ZERO);
        BigDecimal tenth = InvoiceAmounts.tax(invoice.getTaxType(), supply);
        BigDecimal tax = whole ? taxLeft : tenth.min(taxLeft);
        BigDecimal credited = creditedSupply.add(creditedTax);
        BigDecimal paid = allocations.findAllByInvoiceIdInAndReleasedAtIsNull(List.of(invoice.getInvoiceId())).stream()
            .map(SupplierPaymentAllocation::getAmount).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal owed = invoice.getTotalAmount().subtract(credited).subtract(paid).max(BigDecimal.ZERO);
        return new Draft(lines, supply, tax, supply.add(tax), owed, whole, tax.compareTo(tenth) != 0);
    }

    private List<PurchaseCreditNoteResponse> responses(List<PurchaseCreditNote> found) {
        if (found.isEmpty()) {
            return List.of();
        }
        List<String> noteIds = found.stream().map(PurchaseCreditNote::getCreditNoteId).toList();
        Map<String, List<PurchaseCreditNoteLine>> linesOf = InBatches.of(noteIds, creditLines::findAllByCreditNoteIdIn).stream()
            .collect(Collectors.groupingBy(PurchaseCreditNoteLine::getCreditNoteId));
        Map<String, PurchaseInvoiceLine> invoiceLineOf = InBatches.of(linesOf.values().stream().flatMap(List::stream)
            .map(PurchaseCreditNoteLine::getInvoiceLineId).distinct().toList(), invoiceLines::findAllById).stream()
            .collect(Collectors.toMap(PurchaseInvoiceLine::getLineId, Function.identity()));
        Map<String, String> invoiceNumbers = InBatches.of(found.stream().map(PurchaseCreditNote::getInvoiceId).distinct().toList(),
            invoices::findAllById).stream().collect(Collectors.toMap(PurchaseInvoice::getInvoiceId, PurchaseInvoice::getInvoiceNumber));
        Map<String, List<PurchaseCreditNoteCredit>> usesOf = InBatches.of(noteIds, creditUses::findAllByCreditNoteIdIn).stream()
            .collect(Collectors.groupingBy(PurchaseCreditNoteCredit::getCreditNoteId));
        Map<String, CreditView> creditViews = usesOf.isEmpty() ? Map.of()
            : creditQuery.find(found.get(0).getProjectId(), usesOf.values().stream().flatMap(List::stream)
                .map(PurchaseCreditNoteCredit::getReturnId).distinct().toList()).stream()
                .collect(Collectors.toMap(CreditView::returnId, Function.identity()));
        return found.stream().map(one -> new PurchaseCreditNoteResponse(one.getCreditNoteId(), one.getProjectId(), one.getCreditNumber(),
            one.getStatus(), one.getInvoiceId(), invoiceNumbers.get(one.getInvoiceId()), one.getIssueDate(), one.getPartnerId(),
            one.getPartnerName(), one.getSupplierCreditNumber(), one.getSupplyAmount(), one.getTaxAmount(), one.getTotalAmount(),
            one.getReason(), one.isFreesReceipts(),
            linesOf.getOrDefault(one.getCreditNoteId(), List.of()).stream()
                .sorted(Comparator.comparingInt(PurchaseCreditNoteLine::getLineNo)).map(line -> {
                    PurchaseInvoiceLine of = invoiceLineOf.get(line.getInvoiceLineId());
                    return new PurchaseCreditNoteResponse.Line(line.getInvoiceLineId(), line.getLineNo(), of.getOrderNumber(),
                        of.getItemCode(), of.getItemName(), line.getSupplyAmount());
                }).toList(),
            usesOf.getOrDefault(one.getCreditNoteId(), List.of()).stream().map(use -> {
                CreditView view = creditViews.get(use.getReturnId());
                return new PurchaseCreditNoteResponse.Credit(use.getReturnId(), view == null ? null : view.orderNumber(), use.getAmount(),
                    use.live());
            }).toList(),
            one.getCreatedBy(), one.getCreatedAt(), one.getCancelledBy(), one.getCancelledAt(), one.getCancelReason())).toList();
    }
}
