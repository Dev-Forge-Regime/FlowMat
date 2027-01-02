package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.application.publicapi.ShipmentAllowanceSource;
import org.myweb.flowmat.domain.billing.repository.SalesCreditNoteAllowanceRepository;
import org.myweb.flowmat.domain.billing.domain.entity.SalesCreditNoteAllowance;
import org.myweb.flowmat.domain.billing.api.dto.response.AllowanceLineResponse;
import org.myweb.flowmat.domain.billing.api.dto.request.CreditNoteRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.CreditPreviewRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.InvoiceCancelRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.CreditCandidateResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.CreditNoteResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.CreditPreviewResponse;
import org.myweb.flowmat.domain.billing.domain.entity.CreditedReturn;
import org.myweb.flowmat.domain.billing.domain.entity.CustomerPayment;
import org.myweb.flowmat.domain.billing.domain.entity.PaymentAllocation;
import org.myweb.flowmat.domain.billing.domain.entity.SalesCreditNote;
import org.myweb.flowmat.domain.billing.domain.entity.SalesCreditNoteLine;
import org.myweb.flowmat.domain.billing.domain.entity.SalesInvoice;
import org.myweb.flowmat.domain.billing.domain.entity.SalesInvoiceLine;
import org.myweb.flowmat.domain.billing.repository.CreditedReturnRepository;
import org.myweb.flowmat.domain.billing.repository.CustomerPaymentRepository;
import org.myweb.flowmat.domain.billing.repository.PaymentAllocationRepository;
import org.myweb.flowmat.domain.billing.repository.SalesCreditNoteLineRepository;
import org.myweb.flowmat.domain.billing.repository.SalesCreditNoteRepository;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceLineRepository;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.sales.application.publicapi.ReturnCancelGuard;
import org.myweb.flowmat.domain.sales.application.publicapi.ReturnView;
import org.myweb.flowmat.domain.sales.application.publicapi.SalesReturnQuery;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Credit notes that take customer returns off an issued sales invoice (docs/architecture/adr/ADR-070-sales-credit-notes.md): the
 * returns that came back for good, at the invoice's unit price, by the invoice's rules (whole won, lines rounded, tax 10% down when
 * taxable). A credit note takes at most what is still owed on its invoice, after any payments released for it (ADR-092); it is cancelled, never changed, and a return is on at
 * most one issued credit note. A credit note can instead reduce the price of billed lines with nothing coming back
 * (docs/architecture/adr/ADR-094-sales-allowances.md); returns and reductions together take no more than a line billed.
 * Written under the project's billing lock.
 */
@Service
@RequiredArgsConstructor
public class CreditNoteService implements ReturnCancelGuard, ShipmentAllowanceSource {
    private static final int MAX_RETURNS = 200;
    private static final int MAX_NOTE = 500;
    private static final int MAX_REQUEST_ID = 100;
    private static final String EITHER = "A credit note takes returns or price reductions, not both.";

    private final SalesCreditNoteRepository creditNotes;
    private final SalesCreditNoteLineRepository creditLines;
    private final SalesCreditNoteAllowanceRepository allowanceLines;
    private final CreditedSupply creditedSupply;
    private final CreditedReturnRepository credited;
    private final SalesInvoiceRepository invoices;
    private final SalesInvoiceLineRepository invoiceLines;
    private final PaymentAllocationRepository allocations;
    private final InvoiceCredits invoiceCredits;
    private final CustomerPaymentRepository payments;
    private final AllocationReleases releases;
    private final SalesReturnQuery returns;
    private final ClosedMonths closedMonths;
    private final ProjectAccess access;
    private final IdGenerator ids;

    /** Newest number first; an invoice keeps only its own. */
    @Transactional(readOnly = true)
    public List<CreditNoteResponse> list(String projectId, String invoiceId) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        List<SalesCreditNote> found = creditNotes.findAllByProjectId(project).stream()
            .filter(one -> invoiceId == null || invoiceId.isBlank() || invoiceId.trim().equals(one.getInvoiceId()))
            .sorted(Comparator.comparing(SalesCreditNote::getCreditNumber, DocumentNumbers.ORDER).reversed())
            .toList();
        return responses(found);
    }

    /** The returns of the invoice's shipments that came back for good and are on no issued credit note, at its unit prices. */
    @Transactional(readOnly = true)
    public List<CreditCandidateResponse> candidates(String invoiceId) {
        SalesInvoice invoice = invoices.findById(required(invoiceId, "invoiceId")).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectReadAccess(invoice.getProjectId());
        if (!SalesInvoice.ISSUED.equals(invoice.getStatus())) {
            return List.of();
        }
        Map<String, SalesInvoiceLine> lineOf = lineByShipmentLine(invoice);
        List<ReturnView> open = creditable(invoice, lineOf);
        Set<String> taken = credited.findAllByReturnIdIn(open.stream().map(ReturnView::returnId).toList()).stream()
            .map(CreditedReturn::getReturnId).collect(Collectors.toSet());
        return open.stream().filter(one -> !taken.contains(one.returnId())).map(one -> {
            SalesInvoiceLine line = lineOf.get(one.shipmentLineId());
            return new CreditCandidateResponse(one.returnId(), one.returnNumber(), one.returnedOn(), one.reason(), line.getShipmentNumber(),
                line.getItemCode(), line.getItemName(), line.getUnitCode(), one.quantity(), line.getUnitPrice(),
                InvoiceAmounts.lineSupply(one.quantity(), line.getUnitPrice()));
        }).toList();
    }

    /** The invoice's lines, with what issued credit notes already took off each (ADR-094). */
    @Transactional(readOnly = true)
    public List<AllowanceLineResponse> allowanceLines(String invoiceId) {
        SalesInvoice invoice = invoices.findById(required(invoiceId, "invoiceId")).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectReadAccess(invoice.getProjectId());
        if (!SalesInvoice.ISSUED.equals(invoice.getStatus())) {
            return List.of();
        }
        Map<String, CreditedSupply.OfLine> off = creditedSupply.ofInvoice(invoice.getInvoiceId());
        return invoiceLines.findAllByInvoiceIdOrderByLineNo(invoice.getInvoiceId()).stream().map(line -> {
            BigDecimal taken = off.getOrDefault(line.getShipmentLineId(), CreditedSupply.OfLine.NONE).total();
            return new AllowanceLineResponse(line.getLineId(), line.getLineNo(), line.getShipmentNumber(), line.getItemCode(),
                line.getItemName(), line.getUnitCode(), line.getQuantity(), line.getUnitPrice(), line.getSupplyAmount(), taken,
                line.getSupplyAmount().subtract(taken).max(BigDecimal.ZERO));
        }).toList();
    }

    @Override
    @Transactional(readOnly = true)
    public Map<String, BigDecimal> allowances(String projectId, Collection<String> shipmentLineIds) {
        access.requireProjectReadAccess(projectId);
        return creditedSupply.allowedByShipmentLine(projectId, shipmentLineIds);
    }

    /** What a credit note for these returns would come to, and which payments it would take off the invoice (ADR-092). */
    @Transactional(readOnly = true)
    public CreditPreviewResponse preview(CreditPreviewRequest request) {
        String invoiceId = required(request == null ? null : request.invoiceId(), "invoiceId");
        SalesInvoice invoice = invoices.findById(invoiceId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectReadAccess(invoice.getProjectId());
        if (!SalesInvoice.ISSUED.equals(invoice.getStatus())) {
            throw new BusinessException(ErrorCode.CONFLICT, invoice.getInvoiceNumber() + " is cancelled.");
        }
        if (invoice.isOpening()) {
            throw new BusinessException(ErrorCode.CONFLICT, invoice.getInvoiceNumber() + " has no lines to credit; cancel it and enter what is owed instead.");
        }
        Set<String> wanted = new LinkedHashSet<>(request.returnIds() == null ? List.of() : request.returnIds());
        BigDecimal supply;
        if (request.allowances() != null && !request.allowances().isEmpty()) {
            if (!wanted.isEmpty()) {
                throw bad(EITHER);
            }
            supply = InvoiceAmounts.supply(reductions(invoice, request.allowances()).stream()
                .map(SalesCreditNoteAllowance::getSupplyAmount).toList());
        } else {
            Map<String, SalesInvoiceLine> lineOf = lineByShipmentLine(invoice);
            List<ReturnView> chosen = creditable(invoice, lineOf).stream().filter(one -> wanted.contains(one.returnId())).toList();
            checkAgainstReductions(invoice, lineOf, chosen);
            supply = InvoiceAmounts.supply(chosen.stream()
                .map(one -> InvoiceAmounts.lineSupply(one.quantity(), lineOf.get(one.shipmentLineId()).getUnitPrice())).toList());
        }
        BigDecimal tax = tax(invoice, supply);
        BigDecimal total = supply.add(tax);
        BigDecimal owed = owed(invoice);
        BigDecimal shortfall = total.subtract(owed).max(BigDecimal.ZERO);
        Map<String, BigDecimal> on = allocations.findAllByInvoiceIdInAndReleasedAtIsNull(List.of(invoiceId)).stream()
            .collect(Collectors.groupingBy(PaymentAllocation::getPaymentId,
                Collectors.reducing(BigDecimal.ZERO, PaymentAllocation::getAmount, BigDecimal::add)));
        List<CustomerPayment> latest = payments.findAllById(on.keySet()).stream()
            .sorted(Comparator.comparing(CustomerPayment::getReceivedOn).thenComparing(CustomerPayment::getPaymentNumber, DocumentNumbers.ORDER).reversed())
            .toList();
        List<CreditPreviewResponse.Release> plan = new ArrayList<>();
        BigDecimal left = shortfall;
        for (CustomerPayment payment : latest) {
            if (left.signum() <= 0) {
                break;
            }
            BigDecimal there = on.get(payment.getPaymentId());
            BigDecimal amount = there.min(left);
            plan.add(new CreditPreviewResponse.Release(payment.getPaymentId(), payment.getPaymentNumber(), payment.getReceivedOn(),
                there, amount));
            left = left.subtract(amount);
        }
        return new CreditPreviewResponse(supply, tax, total, owed.max(BigDecimal.ZERO), shortfall, left.signum() <= 0, plan);
    }

    /**
     * The tax of a credit note taking this supply off the invoice. The one that takes the last of the supply takes all the tax that
     * is left, so that no rounding stays owed (as on the purchase side, ADR-107); any other takes a tenth rounded down, at most that.
     */
    private BigDecimal tax(SalesInvoice invoice, BigDecimal supply) {
        List<SalesCreditNote> issued = creditNotes.findAllByInvoiceIdIn(List.of(invoice.getInvoiceId())).stream()
            .filter(SalesCreditNote::issued).toList();
        BigDecimal supplyLeft = invoice.getSupplyAmount()
            .subtract(InvoiceAmounts.supply(issued.stream().map(SalesCreditNote::getSupplyAmount).toList()));
        BigDecimal taxLeft = invoice.getTaxAmount()
            .subtract(InvoiceAmounts.supply(issued.stream().map(SalesCreditNote::getTaxAmount).toList())).max(BigDecimal.ZERO);
        return supply.compareTo(supplyLeft) == 0 ? taxLeft : InvoiceAmounts.tax(invoice.getTaxType(), supply).min(taxLeft);
    }

    /** What is still owed: the total less what is paid, credited and written off. */
    private BigDecimal owed(SalesInvoice invoice) {
        BigDecimal paid = allocations.findAllByInvoiceIdInAndReleasedAtIsNull(List.of(invoice.getInvoiceId())).stream()
            .map(PaymentAllocation::getAmount).reduce(BigDecimal.ZERO, BigDecimal::add);
        return invoice.getTotalAmount().subtract(paid)
            .subtract(invoiceCredits.byInvoice(List.of(invoice.getInvoiceId())).getOrDefault(invoice.getInvoiceId(), BigDecimal.ZERO));
    }

    /** The releases asked for are exactly what the credit needs; if what is owed changed since the preview, nothing is done. */
    private static void checkReleases(List<CreditNoteRequest.Release> release, BigDecimal shortfall, SalesInvoice invoice) {
        Set<String> seen = new LinkedHashSet<>();
        BigDecimal sum = BigDecimal.ZERO;
        for (CreditNoteRequest.Release one : release) {
            BigDecimal amount = one == null ? null : Allocations.won(one.amount());
            if (amount == null || one.paymentId() == null || !seen.add(one.paymentId())) {
                throw bad("Each release names a payment once, with whole won more than 0.");
            }
            sum = sum.add(amount);
        }
        if (sum.compareTo(shortfall) != 0) {
            throw new BusinessException(ErrorCode.CONFLICT, "What is owed on " + invoice.getInvoiceNumber()
                + " changed; look at what would be released again.");
        }
    }

    /**
     * Issues a credit note for returns of one issued invoice (ADR-070 decisions 1-4). The same request id answers the credit note it
     * already issued, so a repeat after a lost answer makes no second one.
     */
    @Transactional
    public CreditNoteResponse issue(CreditNoteRequest request) {
        if (request == null) {
            throw bad("Send the credit note.");
        }
        String invoiceId = required(request.invoiceId(), "invoiceId");
        String projectId = invoices.projectOf(invoiceId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(projectId);
        String requestId = text(required(request.requestId(), "requestId"), "requestId", MAX_REQUEST_ID);
        invoices.lockKey(BillingLock.of(projectId));
        SalesCreditNote earlier = creditNotes.findByProjectIdAndRequestId(projectId, requestId).orElse(null);
        if (earlier != null) {
            if (!earlier.getInvoiceId().equals(invoiceId)) {
                throw new BusinessException(ErrorCode.CONFLICT, "This request id already issued a credit note for another invoice.");
            }
            return responses(List.of(earlier)).get(0);
        }
        SalesInvoice invoice = invoices.findForUpdate(invoiceId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        if (!SalesInvoice.ISSUED.equals(invoice.getStatus())) {
            throw new BusinessException(ErrorCode.CONFLICT, invoice.getInvoiceNumber() + " is cancelled.");
        }
        if (invoice.isOpening()) {
            throw new BusinessException(ErrorCode.CONFLICT, invoice.getInvoiceNumber() + " has no lines to credit; cancel it and enter what is owed instead.");
        }
        if (request.issueDate() == null) {
            throw bad("issueDate is required.");
        }
        closedMonths.requireOpen(projectId, request.issueDate());
        if (request.issueDate().isBefore(invoice.getIssueDate())) {
            throw bad("issueDate cannot be before " + invoice.getInvoiceNumber() + " issued on " + invoice.getIssueDate() + ".");
        }
        String reason = text(request.reason(), "reason", MAX_NOTE);
        if (reason == null) {
            throw bad("Say why the invoice is reduced.");
        }
        List<String> wanted = new ArrayList<>(new LinkedHashSet<>(request.returnIds() == null ? List.of() : request.returnIds()));
        boolean reducing = request.allowances() != null && !request.allowances().isEmpty();
        if (reducing && !wanted.isEmpty()) {
            throw bad(EITHER);
        }
        if (!reducing && wanted.isEmpty()) {
            throw bad("Choose at least one return.");
        }
        if (wanted.size() > MAX_RETURNS) {
            throw bad("A credit note takes at most " + MAX_RETURNS + " returns.");
        }
        Map<String, SalesInvoiceLine> lineOf = lineByShipmentLine(invoice);
        List<SalesCreditNoteAllowance> reductions = reducing ? reductions(invoice, request.allowances()) : List.of();
        Map<String, ReturnView> found = returns.find(projectId, wanted).stream().collect(Collectors.toMap(ReturnView::returnId, Function.identity()));
        Set<String> taken = credited.findAllByReturnIdIn(wanted).stream().map(CreditedReturn::getReturnId).collect(Collectors.toSet());
        List<ReturnView> chosen = new ArrayList<>();
        for (String returnId : wanted) {
            ReturnView one = found.get(returnId);
            if (one == null || !lineOf.containsKey(one.shipmentLineId())) {
                throw bad("Choose returns of what " + invoice.getInvoiceNumber() + " billed.");
            }
            if (!one.live()) {
                throw new BusinessException(ErrorCode.CONFLICT, one.returnNumber() + " is cancelled.");
            }
            if (one.replace()) {
                throw new BusinessException(ErrorCode.CONFLICT, one.returnNumber() + " is shipped again, so nothing is credited for it.");
            }
            if (taken.contains(returnId)) {
                throw new BusinessException(ErrorCode.CONFLICT, one.returnNumber() + " is already on a credit note.");
            }
            if (request.issueDate().isBefore(one.returnedOn())) {
                throw bad("issueDate cannot be before " + one.returnNumber() + " came back on " + one.returnedOn() + ".");
            }
            chosen.add(one);
        }
        chosen.sort(Comparator.comparing(ReturnView::returnNumber, DocumentNumbers.ORDER));
        checkAgainstReductions(invoice, lineOf, chosen);

        SalesCreditNote note = new SalesCreditNote();
        note.setCreditNoteId(ids.generate());
        note.setProjectId(projectId);
        note.setInvoiceId(invoice.getInvoiceId());
        note.setCreditNumber(String.format(Locale.ROOT, "CN-%04d", creditNotes.countByProjectId(projectId) + 1));
        note.setStatus(SalesCreditNote.ISSUED);
        note.setIssueDate(request.issueDate());
        note.setPartnerId(invoice.getPartnerId());
        note.setPartnerName(invoice.getPartnerName());
        List<SalesCreditNoteLine> lines = new ArrayList<>();
        for (ReturnView one : chosen) {
            SalesInvoiceLine billed = lineOf.get(one.shipmentLineId());
            SalesCreditNoteLine line = new SalesCreditNoteLine();
            line.setLineId(ids.generate());
            line.setCreditNoteId(note.getCreditNoteId());
            line.setLineNo(lines.size() + 1);
            line.setReturnId(one.returnId());
            line.setReturnNumber(one.returnNumber());
            line.setShipmentLineId(one.shipmentLineId());
            line.setItemId(billed.getItemId());
            line.setItemCode(billed.getItemCode());
            line.setItemName(billed.getItemName());
            line.setUnitCode(billed.getUnitCode());
            line.setQuantity(one.quantity());
            line.setUnitPrice(billed.getUnitPrice());
            line.setSupplyAmount(InvoiceAmounts.lineSupply(one.quantity(), billed.getUnitPrice()));
            lines.add(line);
        }
        BigDecimal supply = InvoiceAmounts.supply(reducing
            ? reductions.stream().map(SalesCreditNoteAllowance::getSupplyAmount).toList()
            : lines.stream().map(SalesCreditNoteLine::getSupplyAmount).toList());
        BigDecimal tax = tax(invoice, supply);
        BigDecimal total = supply.add(tax);
        if (total.signum() <= 0) {
            throw bad("These returns are worth nothing on " + invoice.getInvoiceNumber() + "; nothing is credited.");
        }
        // Only what is still owed is taken off. Money already received for it is released from the invoice first, if asked (ADR-092).
        BigDecimal shortfall = total.subtract(owed(invoice));
        List<CreditNoteRequest.Release> release = request.releases() == null ? List.of() : request.releases();
        if (!release.isEmpty()) {
            checkReleases(release, shortfall, invoice);
        } else if (shortfall.signum() > 0) {
            throw new BusinessException(ErrorCode.CONFLICT, "The credit is " + total.toPlainString() + " but only "
                + total.subtract(shortfall).max(BigDecimal.ZERO).toPlainString() + " is still owed on " + invoice.getInvoiceNumber()
                + "; release a payment from it first.");
        }
        note.setSupplyAmount(supply);
        note.setTaxAmount(tax);
        note.setTotalAmount(total);
        note.setReason(reason);
        note.setRequestId(requestId);
        note.setCreatedBy(access.requireCurrentUserId());
        note.setCreatedAt(now());
        creditNotes.saveAndFlush(note);
        for (CreditNoteRequest.Release one : release) {
            CustomerPayment payment = payments.findById(one.paymentId())
                .filter(theirs -> theirs.getProjectId().equals(projectId))
                .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
            // The note's id as the release's request: a repeat of this request answers the note above and releases nothing.
            releases.release(payment, invoiceId, invoice.getInvoiceNumber(), Allocations.won(one.amount()), note.getCreditNoteId(),
                note.getCreditNoteId(), note.getCreatedBy());
        }
        creditLines.saveAllAndFlush(lines);
        reductions.forEach(one -> one.setCreditNoteId(note.getCreditNoteId()));
        allowanceLines.saveAllAndFlush(reductions);
        credited.saveAllAndFlush(chosen.stream().map(one -> {
            CreditedReturn row = new CreditedReturn();
            row.setReturnId(one.returnId());
            row.setCreditNoteId(note.getCreditNoteId());
            row.setProjectId(projectId);
            return row;
        }).toList());
        return responses(List.of(note)).get(0);
    }

    /**
     * The lines of a price reduction, checked: each a line of this invoice, once, in whole won more than 0 and no more than the
     * line still has after the issued credit notes (ADR-094 decisions 2 and 3). In the invoice's line order, without a note id.
     */
    private List<SalesCreditNoteAllowance> reductions(SalesInvoice invoice, List<CreditNoteRequest.Allowance> asked) {
        Map<String, SalesInvoiceLine> billed = invoiceLines.findAllByInvoiceIdOrderByLineNo(invoice.getInvoiceId()).stream()
            .collect(Collectors.toMap(SalesInvoiceLine::getLineId, Function.identity()));
        Map<String, CreditedSupply.OfLine> off = creditedSupply.ofInvoice(invoice.getInvoiceId());
        Set<String> seen = new LinkedHashSet<>();
        List<SalesInvoiceLine> chosen = new ArrayList<>();
        Map<String, BigDecimal> amountOf = new java.util.HashMap<>();
        for (CreditNoteRequest.Allowance one : asked) {
            SalesInvoiceLine line = one == null || one.invoiceLineId() == null ? null : billed.get(one.invoiceLineId());
            if (line == null || !seen.add(line.getLineId())) {
                throw bad("Name lines of " + invoice.getInvoiceNumber() + ", each once.");
            }
            BigDecimal amount = Allocations.won(one.supplyAmount());
            if (amount == null) {
                throw bad("A price reduction is whole won, more than 0.");
            }
            BigDecimal left = line.getSupplyAmount()
                .subtract(off.getOrDefault(line.getShipmentLineId(), CreditedSupply.OfLine.NONE).total()).max(BigDecimal.ZERO);
            if (amount.compareTo(left) > 0) {
                throw new BusinessException(ErrorCode.CONFLICT, "Line " + line.getLineNo() + " of " + invoice.getInvoiceNumber()
                    + " has " + left.toPlainString() + " left to take off.");
            }
            chosen.add(line);
            amountOf.put(line.getLineId(), amount);
        }
        chosen.sort(Comparator.comparingInt(SalesInvoiceLine::getLineNo));
        List<SalesCreditNoteAllowance> rows = new ArrayList<>();
        for (SalesInvoiceLine line : chosen) {
            SalesCreditNoteAllowance row = new SalesCreditNoteAllowance();
            row.setLineId(ids.generate());
            row.setLineNo(rows.size() + 1);
            row.setInvoiceLineId(line.getLineId());
            row.setShipmentLineId(line.getShipmentLineId());
            row.setItemId(line.getItemId());
            row.setItemCode(line.getItemCode());
            row.setItemName(line.getItemName());
            row.setUnitCode(line.getUnitCode());
            row.setSupplyAmount(amountOf.get(line.getLineId()));
            rows.add(row);
        }
        return rows;
    }

    /**
     * On a line with a price reduction, returns are not credited past what the line billed (ADR-094 decision 3). Lines without one
     * are left as ADR-070 has them.
     */
    private void checkAgainstReductions(SalesInvoice invoice, Map<String, SalesInvoiceLine> lineOf, List<ReturnView> chosen) {
        Map<String, CreditedSupply.OfLine> off = creditedSupply.ofInvoice(invoice.getInvoiceId());
        Map<String, BigDecimal> adding = chosen.stream().collect(Collectors.groupingBy(ReturnView::shipmentLineId, Collectors.reducing(
            BigDecimal.ZERO, one -> InvoiceAmounts.lineSupply(one.quantity(), lineOf.get(one.shipmentLineId()).getUnitPrice()),
            BigDecimal::add)));
        adding.forEach((shipmentLineId, amount) -> {
            CreditedSupply.OfLine already = off.getOrDefault(shipmentLineId, CreditedSupply.OfLine.NONE);
            SalesInvoiceLine line = lineOf.get(shipmentLineId);
            if (already.allowed().signum() > 0 && already.total().add(amount).compareTo(line.getSupplyAmount()) > 0) {
                throw new BusinessException(ErrorCode.CONFLICT, "Line " + line.getLineNo() + " of " + invoice.getInvoiceNumber()
                    + " has a price reduction on " + reducedBy(invoice.getInvoiceId(), shipmentLineId)
                    + "; these returns would take off more than it billed. Cancel that credit note first.");
            }
        });
    }

    /** The numbers of the issued credit notes that reduce the price of this shipped line. */
    private String reducedBy(String invoiceId, String shipmentLineId) {
        Set<String> notes = allowanceLines.findAllByShipmentLineIdIn(List.of(shipmentLineId)).stream()
            .map(SalesCreditNoteAllowance::getCreditNoteId).collect(Collectors.toSet());
        return creditNotes.findAllByInvoiceIdIn(List.of(invoiceId)).stream()
            .filter(one -> one.issued() && notes.contains(one.getCreditNoteId()))
            .map(SalesCreditNote::getCreditNumber).sorted(DocumentNumbers.ORDER).collect(Collectors.joining(", "));
    }

    /** Cancels a credit note, saying why; its returns can be credited again and the invoice is owed again. A repeat answers it. */
    @Transactional
    public CreditNoteResponse cancel(String creditNoteId, InvoiceCancelRequest request) {
        String projectId = creditNotes.projectOf(creditNoteId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(projectId);
        invoices.lockKey(BillingLock.of(projectId));
        SalesCreditNote note = creditNotes.findById(creditNoteId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        if (!note.issued()) {
            return responses(List.of(note)).get(0);
        }
        closedMonths.requireOpen(projectId, note.getIssueDate());
        String reason = request == null ? null : text(request.reason(), "reason", MAX_NOTE);
        if (reason == null) {
            throw bad("Say why the credit note is cancelled.");
        }
        credited.deleteAllInBatch(credited.findAllByCreditNoteId(creditNoteId));
        note.setStatus(SalesCreditNote.CANCELLED);
        note.setCancelledBy(access.requireCurrentUserId());
        note.setCancelledAt(now());
        note.setCancelReason(reason);
        creditNotes.saveAndFlush(note);
        return responses(List.of(note)).get(0);
    }

    /** Refuses (409) cancelling a return that is on an issued credit note (ADR-070 decision 6). */
    @Override
    public void checkCancel(String projectId, String returnId) {
        invoices.lockKey(BillingLock.of(projectId));
        credited.findById(returnId).ifPresent(row -> {
            String number = creditNotes.findById(row.getCreditNoteId()).map(SalesCreditNote::getCreditNumber).orElse(row.getCreditNoteId());
            throw new BusinessException(ErrorCode.CONFLICT, "Credit note " + number + " takes this return off its invoice; cancel it first.");
        });
    }

    /** The returns of the invoice's shipment lines that came back for good and are not cancelled. */
    private List<ReturnView> creditable(SalesInvoice invoice, Map<String, SalesInvoiceLine> lineOf) {
        List<String> shipmentIds = lineOf.values().stream().map(SalesInvoiceLine::getShipmentId).distinct().toList();
        return returns.ofShipments(invoice.getProjectId(), shipmentIds).stream()
            .filter(one -> one.live() && !one.replace() && lineOf.containsKey(one.shipmentLineId()))
            .toList();
    }

    private Map<String, SalesInvoiceLine> lineByShipmentLine(SalesInvoice invoice) {
        return invoiceLines.findAllByInvoiceIdOrderByLineNo(invoice.getInvoiceId()).stream()
            .collect(Collectors.toMap(SalesInvoiceLine::getShipmentLineId, Function.identity(), (one, other) -> one));
    }

    private List<CreditNoteResponse> responses(List<SalesCreditNote> found) {
        if (found.isEmpty()) {
            return List.of();
        }
        Map<String, List<SalesCreditNoteLine>> linesOf = creditLines.findAllByCreditNoteIdIn(found.stream()
            .map(SalesCreditNote::getCreditNoteId).toList()).stream().collect(Collectors.groupingBy(SalesCreditNoteLine::getCreditNoteId));
        Map<String, SalesInvoice> invoiceOf = invoices.findAllById(found.stream().map(SalesCreditNote::getInvoiceId).distinct().toList())
            .stream().collect(Collectors.toMap(SalesInvoice::getInvoiceId, Function.identity()));
        Map<String, List<SalesCreditNoteAllowance>> reducedOf = allowanceLines.findAllByCreditNoteIdIn(found.stream()
            .map(SalesCreditNote::getCreditNoteId).toList()).stream()
            .collect(Collectors.groupingBy(SalesCreditNoteAllowance::getCreditNoteId));
        return found.stream().map(one -> {
            SalesInvoice invoice = invoiceOf.get(one.getInvoiceId());
            return new CreditNoteResponse(one.getCreditNoteId(), one.getProjectId(), one.getCreditNumber(), one.getStatus(),
                one.getInvoiceId(), invoice == null ? null : invoice.getInvoiceNumber(), one.getIssueDate(), one.getPartnerId(),
                one.getPartnerName(), invoice == null ? null : invoice.getTaxType(), one.getSupplyAmount(), one.getTaxAmount(),
                one.getTotalAmount(), one.getReason(), reducedOf.containsKey(one.getCreditNoteId())
                    ? reducedOf.get(one.getCreditNoteId()).stream().sorted(Comparator.comparingInt(SalesCreditNoteAllowance::getLineNo))
                        .map(line -> new CreditNoteResponse.Line(line.getLineId(), line.getLineNo(), null, null, line.getItemCode(),
                            line.getItemName(), line.getUnitCode(), null, null, line.getSupplyAmount())).toList()
                    : linesOf.getOrDefault(one.getCreditNoteId(), List.of()).stream()
                        .sorted(Comparator.comparingInt(SalesCreditNoteLine::getLineNo))
                        .map(line -> new CreditNoteResponse.Line(line.getLineId(), line.getLineNo(), line.getReturnId(),
                            line.getReturnNumber(), line.getItemCode(), line.getItemName(), line.getUnitCode(), line.getQuantity(),
                            line.getUnitPrice(), line.getSupplyAmount())).toList(),
                one.getCreatedBy(), one.getCreatedAt(), one.getCancelledBy(), one.getCancelledAt(), one.getCancelReason(),
                reducedOf.containsKey(one.getCreditNoteId()) ? "allowance" : "return");
        }).toList();
    }

    private static OffsetDateTime now() {
        return OffsetDateTime.now().truncatedTo(ChronoUnit.MICROS);
    }

    private static String required(String value, String field) {
        if (value == null || value.isBlank()) {
            throw bad(field + " is required.");
        }
        return value.trim();
    }

    private static String text(String value, String field, int max) {
        StorableText.require(value, field);
        String trimmed = value == null || value.isBlank() ? null : value.trim();
        if (trimmed != null && trimmed.length() > max) {
            throw bad(field + " must be at most " + max + " characters.");
        }
        return trimmed;
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
