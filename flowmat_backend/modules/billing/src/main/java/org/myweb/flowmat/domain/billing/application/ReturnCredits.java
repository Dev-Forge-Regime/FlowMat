package org.myweb.flowmat.domain.billing.application;

import org.myweb.flowmat.global.util.DocumentNumbers;
import java.util.ArrayList;
import org.myweb.flowmat.global.util.InBatches;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseInvoiceLine;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseCreditNoteLine;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseCreditNoteCredit;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseCreditNote;
import org.myweb.flowmat.domain.billing.repository.PurchaseInvoiceLineRepository;
import org.myweb.flowmat.domain.billing.repository.PurchaseCreditNoteLineRepository;
import org.myweb.flowmat.domain.billing.repository.PurchaseCreditNoteRepository;
import org.myweb.flowmat.domain.billing.repository.PurchaseCreditNoteCreditRepository;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.OffsetDateTime;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.CreditUseRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.CreditOptionResponse;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPayment;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPaymentCredit;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.billing.repository.SupplierPaymentCreditRepository;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.purchasing.application.publicapi.CreditView;
import org.myweb.flowmat.domain.purchasing.application.publicapi.PurchaseCreditGuard;
import org.myweb.flowmat.domain.purchasing.application.publicapi.PurchaseCreditQuery;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * The supplier's return credits (PO47) that offset payments and supplier credit notes (ADR-107) use (docs/architecture/adr/ADR-068-return-credit-offset.md). A credit
 * gives at most what stands of it in whole won, less what live offsets used; purchasing asks before a credit changes, so it never
 * falls below what was used. Reads and writes under the project's billing lock.
 */
@Component
@RequiredArgsConstructor
public class ReturnCredits implements PurchaseCreditGuard {
    private static final int MAX_CREDITS = 200;

    private final PurchaseCreditQuery credits;
    private final SupplierPaymentCreditRepository uses;
    private final PurchaseCreditNoteCreditRepository noteUses;
    private final PurchaseCreditNoteRepository creditNotes;
    private final PurchaseCreditNoteLineRepository creditNoteLines;
    private final PurchaseInvoiceLineRepository invoiceLines;
    private final SalesInvoiceRepository locks;
    private final PartnerQuery partners;
    private final ProjectAccess access;

    /** The supplier's credits with what is left of each, oldest first; one withdrawn or used up is listed with nothing left. */
    @Transactional(readOnly = true)
    public List<CreditOptionResponse> options(String projectId, String partnerId) {
        if (projectId == null || projectId.isBlank() || partnerId == null || partnerId.isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId and partnerId are required.");
        }
        access.requireProjectReadAccess(projectId.trim());
        PartnerView supplier = partners.find(projectId.trim(), partnerId.trim()).filter(PartnerView::supplier)
            .orElseThrow(() -> new BusinessException(ErrorCode.BAD_REQUEST, "Choose a supplier of this project."));
        List<CreditView> theirs = credits.creditsFrom(projectId.trim(), supplier.partnerId(), supplier.partnerName());
        Map<String, BigDecimal> used = used(theirs.stream().map(CreditView::returnId).toList());
        return theirs.stream().map(one -> {
            BigDecimal standing = whole(one.amount());
            BigDecimal spent = used.getOrDefault(one.returnId(), BigDecimal.ZERO);
            return new CreditOptionResponse(one.returnId(), one.purchaseOrderId(), one.orderNumber(), one.itemId(), one.lotNo(),
                one.returnedQuantity(), one.creditNote(), one.creditedAt(), standing, spent, standing.subtract(spent).max(BigDecimal.ZERO));
        }).toList();
    }

    /**
     * Records the credits an offset payment uses (ADR-068 decision 2): each a credit of the payment's supplier, at most what is left
     * of it, all adding up to the payment's amount. Refuses credits on a payment that is not an offset.
     */
    void use(SupplierPayment payment, List<CreditUseRequest> wanted, boolean separate) {
        List<CreditUseRequest> typed = wanted == null ? List.of() : wanted;
        if (typed.isEmpty()) {
            return;
        }
        if (!"offset".equals(payment.getMethod())) {
            throw bad("Only an offset uses return credits.");
        }
        if (typed.size() > MAX_CREDITS) {
            throw bad("An offset uses at most " + MAX_CREDITS + " credits.");
        }
        Set<String> seen = new HashSet<>();
        for (CreditUseRequest one : typed) {
            if (one == null || one.returnId() == null || one.returnId().isBlank()) {
                throw bad("Each credit names its returnId.");
            }
            if (!seen.add(one.returnId().trim())) {
                throw bad("A credit is named twice.");
            }
        }
        Map<String, CreditView> found = credits.find(payment.getProjectId(), seen).stream()
            .collect(Collectors.toMap(CreditView::returnId, Function.identity()));
        Map<String, BigDecimal> used = used(seen);
        BigDecimal total = BigDecimal.ZERO;
        OffsetDateTime at = OffsetDateTime.now().truncatedTo(java.time.temporal.ChronoUnit.MICROS);
        for (CreditUseRequest one : typed) {
            CreditView credit = found.get(one.returnId().trim());
            if (credit == null || !credit.isFrom(payment.getPartnerId(), payment.getPartnerName())) {
                throw bad("Choose a return credit of " + payment.getPartnerName() + ".");
            }
            BigDecimal left = whole(credit.amount()).subtract(used.getOrDefault(credit.returnId(), BigDecimal.ZERO));
            BigDecimal amount = one.amount() == null ? left : Allocations.won(one.amount());
            if (amount == null || amount.signum() <= 0) {
                throw bad("The credit on " + credit.orderNumber() + " is used in whole won, more than 0.");
            }
            if (amount.compareTo(left) > 0) {
                throw new BusinessException(ErrorCode.CONFLICT, "Only " + left.max(BigDecimal.ZERO).toPlainString()
                    + " is left of the credit on " + credit.orderNumber() + ".");
            }
            if (!separate) {
                requireNotTakenByNote(payment.getProjectId(), payment.getPartnerId(), credit);
            }
            total = total.add(amount);
            SupplierPaymentCredit row = new SupplierPaymentCredit();
            row.setPaymentId(payment.getPaymentId());
            row.setReturnId(credit.returnId());
            row.setProjectId(payment.getProjectId());
            row.setAmount(amount);
            row.setCreatedAt(at);
            uses.save(row);
        }
        if (total.compareTo(payment.getAmount()) != 0) {
            throw bad("The credits add up to " + total.toPlainString() + "; the offset is " + payment.getAmount().toPlainString() + ".");
        }
        uses.flush();
    }

    /**
     * The supplier's credit note's share of its return credits (ADR-107 decision 7): each at most what is left of it, together at most
     * the credit note's total. Naming none while a credit on the same order and item has something left is refused unless the request
     * says it is a different return (decision 8). Under the billing lock.
     */
    void useByNote(PurchaseCreditNote note, List<CreditUseRequest> wanted, List<PurchaseInvoiceLine> takenFrom, boolean separate) {
        List<CreditUseRequest> typed = wanted == null ? List.of() : wanted;
        if (typed.isEmpty()) {
            if (!separate) {
                requireNoneLeftFor(note, takenFrom);
            }
            return;
        }
        if (typed.size() > MAX_CREDITS) {
            throw bad("A credit note uses at most " + MAX_CREDITS + " return credits.");
        }
        Set<String> seen = new HashSet<>();
        for (CreditUseRequest one : typed) {
            if (one == null || one.returnId() == null || one.returnId().isBlank() || !seen.add(one.returnId().trim())) {
                throw bad("Each credit names its returnId, once.");
            }
        }
        Map<String, CreditView> found = credits.find(note.getProjectId(), seen).stream()
            .collect(Collectors.toMap(CreditView::returnId, Function.identity()));
        Map<String, BigDecimal> used = used(seen);
        BigDecimal total = BigDecimal.ZERO;
        OffsetDateTime at = Fields.now();
        List<PurchaseCreditNoteCredit> rows = new ArrayList<>();
        for (CreditUseRequest one : typed) {
            CreditView credit = found.get(one.returnId().trim());
            if (credit == null || !credit.isFrom(note.getPartnerId(), note.getPartnerName())) {
                throw bad("Choose a return credit of " + note.getPartnerName() + ".");
            }
            BigDecimal left = whole(credit.amount()).subtract(used.getOrDefault(credit.returnId(), BigDecimal.ZERO))
                .max(BigDecimal.ZERO);
            BigDecimal amount = one.amount() == null ? left : Allocations.won(one.amount());
            if (amount == null || amount.signum() <= 0 || amount.compareTo(left) > 0) {
                throw new BusinessException(ErrorCode.CONFLICT, "Only " + left.toPlainString() + " is left of the credit on "
                    + credit.orderNumber() + ".");
            }
            total = total.add(amount);
            PurchaseCreditNoteCredit row = new PurchaseCreditNoteCredit();
            row.setCreditNoteId(note.getCreditNoteId());
            row.setReturnId(credit.returnId());
            row.setProjectId(note.getProjectId());
            row.setAmount(amount);
            row.setCreatedAt(at);
            rows.add(row);
        }
        if (total.compareTo(note.getTotalAmount()) > 0) {
            throw bad("The credits add up to " + total.toPlainString() + ", more than the " + note.getTotalAmount().toPlainString()
                + " of the credit note.");
        }
        noteUses.saveAllAndFlush(rows);
    }

    /** Releases what a cancelled credit note used. */
    void releaseNote(String creditNoteId, OffsetDateTime at) {
        List<PurchaseCreditNoteCredit> live = noteUses.findAllByCreditNoteIdIn(List.of(creditNoteId)).stream()
            .filter(PurchaseCreditNoteCredit::live).toList();
        live.forEach(one -> one.setReleasedAt(at));
        noteUses.saveAllAndFlush(live);
    }

    private void requireNoneLeftFor(PurchaseCreditNote note, List<PurchaseInvoiceLine> takenFrom) {
        Set<String> lines = takenFrom.stream().map(line -> line.getPurchaseOrderId() + "|" + line.getItemId()).collect(Collectors.toSet());
        List<CreditView> theirs = credits.creditsFrom(note.getProjectId(), note.getPartnerId(), note.getPartnerName()).stream()
            .filter(one -> lines.contains(one.purchaseOrderId() + "|" + one.itemId())).toList();
        Map<String, BigDecimal> used = used(theirs.stream().map(CreditView::returnId).toList());
        for (CreditView one : theirs) {
            BigDecimal left = whole(one.amount()).subtract(used.getOrDefault(one.returnId(), BigDecimal.ZERO));
            if (left.signum() > 0) {
                throw new BusinessException(ErrorCode.CONFLICT, "A return credit on " + one.orderNumber() + " has " + left.toPlainString()
                    + " left and may be the same return; use it, or send confirmSeparate if it is another.");
            }
        }
    }

    /** A credit note that named no credit and took money off the same order and item may have been for this very return. */
    private void requireNotTakenByNote(String projectId, String partnerId, CreditView credit) {
        List<PurchaseCreditNote> notes = creditNotes.findAllByProjectId(projectId).stream()
            .filter(one -> one.recorded() && one.getPartnerId().equals(partnerId)).toList();
        if (notes.isEmpty()) {
            return;
        }
        Set<String> linked = InBatches.of(notes.stream().map(PurchaseCreditNote::getCreditNoteId).toList(),
            noteUses::findAllByCreditNoteIdIn).stream().map(PurchaseCreditNoteCredit::getCreditNoteId).collect(Collectors.toSet());
        List<PurchaseCreditNote> unlinked = notes.stream().filter(one -> !linked.contains(one.getCreditNoteId())).toList();
        List<PurchaseCreditNoteLine> taken = InBatches.of(unlinked.stream().map(PurchaseCreditNote::getCreditNoteId).toList(),
            creditNoteLines::findAllByCreditNoteIdIn);
        Map<String, PurchaseInvoiceLine> lineOf = InBatches.of(taken.stream().map(PurchaseCreditNoteLine::getInvoiceLineId).distinct()
            .toList(), invoiceLines::findAllById).stream().collect(Collectors.toMap(PurchaseInvoiceLine::getLineId, Function.identity()));
        Set<String> same = taken.stream().filter(one -> {
            PurchaseInvoiceLine line = lineOf.get(one.getInvoiceLineId());
            return line.getPurchaseOrderId().equals(credit.purchaseOrderId()) && line.getItemId().equals(credit.itemId());
        }).map(PurchaseCreditNoteLine::getCreditNoteId).collect(Collectors.toSet());
        if (!same.isEmpty()) {
            String numbers = unlinked.stream().filter(one -> same.contains(one.getCreditNoteId())).map(PurchaseCreditNote::getCreditNumber)
                .sorted(DocumentNumbers.ORDER).collect(Collectors.joining(", "));
            throw new BusinessException(ErrorCode.CONFLICT, numbers + " already takes money off " + credit.orderNumber()
                + " for this item and may be the same return; send confirmSeparate if this credit is another.");
        }
    }

    /** Releases what a cancelled payment used, so the credit can be used again. */
    void release(String paymentId, OffsetDateTime at) {
        List<SupplierPaymentCredit> live = uses.findAllByPaymentIdIn(List.of(paymentId)).stream().filter(SupplierPaymentCredit::live).toList();
        live.forEach(one -> one.setReleasedAt(at));
        uses.saveAllAndFlush(live);
    }

    /** Refuses (409) changing a credit to less than live offsets and credit notes used of it (ADR-068 decision 4). */
    @Override
    public void checkChange(String projectId, String returnId, BigDecimal amount) {
        locks.lockKey(BillingLock.of(projectId));
        BigDecimal spent = used(List.of(returnId)).getOrDefault(returnId, BigDecimal.ZERO);
        if (spent.signum() > 0 && (amount == null || whole(amount).compareTo(spent) < 0)) {
            boolean byNote = !noteUses.findAllByReturnIdInAndReleasedAtIsNull(List.of(returnId)).isEmpty();
            throw new BusinessException(ErrorCode.CONFLICT, spent.toPlainString() + " of this credit is used by "
                + (byNote ? "offset payments or supplier credit notes" : "offset payments")
                + "; cancel them before " + (amount == null ? "withdrawing it." : "lowering it below that."));
        }
    }

    private Map<String, BigDecimal> used(java.util.Collection<String> returnIds) {
        if (returnIds.isEmpty()) {
            return Map.of();
        }
        Map<String, BigDecimal> used = uses.findAllByReturnIdInAndReleasedAtIsNull(returnIds).stream().collect(Collectors.groupingBy(
            SupplierPaymentCredit::getReturnId, Collectors.reducing(BigDecimal.ZERO, SupplierPaymentCredit::getAmount, BigDecimal::add)));
        noteUses.findAllByReturnIdInAndReleasedAtIsNull(returnIds).forEach(one -> used.merge(one.getReturnId(), one.getAmount(),
            BigDecimal::add));
        return new java.util.HashMap<>(used);
    }

    /** The credit in whole won, down; 0 for one withdrawn. */
    private static BigDecimal whole(BigDecimal amount) {
        return amount == null ? BigDecimal.ZERO : amount.setScale(0, RoundingMode.DOWN);
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
