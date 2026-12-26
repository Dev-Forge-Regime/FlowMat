package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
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
import org.myweb.flowmat.domain.billing.api.dto.request.AllocationRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.SupplierPaymentRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.PaymentApplyRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.PaymentCancelRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.PaymentReleaseRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.SupplierPaymentResponse;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPayment;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPaymentAllocation;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseInvoice;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPaymentRelease;
import org.myweb.flowmat.domain.billing.repository.SupplierPaymentRepository;
import org.myweb.flowmat.domain.billing.repository.SupplierPaymentAllocationRepository;
import org.myweb.flowmat.domain.billing.repository.PurchaseInvoiceRepository;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.billing.repository.SupplierPaymentReleaseRepository;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerBilling;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.myweb.flowmat.global.util.InBatches;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.myweb.flowmat.domain.billing.repository.SupplierPaymentCreditRepository;
import org.myweb.flowmat.domain.purchasing.application.publicapi.CreditView;
import org.myweb.flowmat.domain.purchasing.application.publicapi.PurchaseCreditQuery;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPaymentCredit;

/**
 * Money paid to suppliers, or settled without money, and put on their purchase invoices
 * (docs/architecture/adr/ADR-058-purchase-invoices.md decision 5), by the rules of customer payments (ADR-057): whole won, an
 * invoice's live allocations at most its total and a payment's at most its amount, under the project's billing lock. A payment is
 * cancelled, never changed; cancelling it releases what it paid.
 */
@Service
@RequiredArgsConstructor
public class SupplierPaymentService {
    public static final Set<String> METHODS = Set.of("bank_transfer", "cash", "card", "bill", "offset", "other");
    private static final int MAX_ALLOCATIONS = 200;
    private static final int MAX_NOTE = 500;
    private static final int MAX_REFERENCE = 100;
    private static final int MAX_REQUEST_ID = 100;

    private final SupplierPaymentRepository payments;
    private final SupplierPaymentAllocationRepository allocations;
    private final SupplierPaymentReleaseRepository released;
    private final ReturnCredits returnCredits;
    private final SupplierPaymentCreditRepository creditUses;
    private final PurchaseInvoiceRepository invoices;
    private final PurchaseCredits credits;
    private final SalesInvoiceRepository locks;
    private final PartnerQuery partners;
    private final PurchaseCreditQuery creditQuery;
    private final ClosedMonths closedMonths;
    private final ProjectAccess access;
    private final IdGenerator ids;

    /** Newest number first; a supplier keeps only theirs. */
    @Transactional(readOnly = true)
    public List<SupplierPaymentResponse> list(String projectId, String partnerId) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        List<SupplierPayment> found = payments.findAllByProjectId(project).stream()
            .filter(one -> partnerId == null || partnerId.isBlank() || partnerId.trim().equals(one.getPartnerId()))
            .sorted(Comparator.comparing(SupplierPayment::getPaymentNumber, DocumentNumbers.ORDER).reversed())
            .toList();
        return responses(found);
    }

    @Transactional(readOnly = true)
    public SupplierPaymentResponse get(String paymentId) {
        SupplierPayment payment = payments.findById(paymentId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectReadAccess(payment.getProjectId());
        return responses(List.of(payment)).get(0);
    }

    /**
     * Records money paid to one supplier and puts it on their purchase invoices (ADR-058 decision 5). The same request id answers the
     * payment it already recorded, so a repeat after a lost answer records nothing more.
     */
    @Transactional
    public SupplierPaymentResponse record(SupplierPaymentRequest request) {
        if (request == null) {
            throw bad("Send the payment.");
        }
        String projectId = required(request.projectId(), "projectId");
        access.requireProjectWriteAccess(projectId);
        String requestId = text(required(request.requestId(), "requestId"), "requestId", MAX_REQUEST_ID);
        locks.lockKey(BillingLock.of(projectId));
        SupplierPayment earlier = payments.findByProjectIdAndRequestId(projectId, requestId).orElse(null);
        if (earlier != null) {
            return responses(List.of(earlier)).get(0);
        }
        PartnerBilling supplier = partners.billingDetails(projectId, required(request.partnerId(), "partnerId"))
            .filter(one -> partners.find(projectId, one.partnerId()).map(PartnerView::supplier).orElse(false))
            .orElseThrow(() -> bad("Choose a supplier of this project."));
        if (request.paidOn() == null) {
            throw bad("paidOn is required.");
        }
        closedMonths.requireOpen(projectId, request.paidOn());
        BigDecimal amount = Allocations.won(request.amount());
        if (amount == null) {
            throw bad("amount is whole won, more than 0 and at most " + Allocations.MAX_AMOUNT.toPlainString() + ".");
        }
        String method = request.method() == null ? null : request.method().trim().toLowerCase(Locale.ROOT);
        if (method == null || !METHODS.contains(method)) {
            throw bad("method is bank_transfer, cash, card, bill, offset or other.");
        }
        SupplierPayment payment = new SupplierPayment();
        payment.setPaymentId(ids.generate());
        payment.setProjectId(projectId);
        payment.setPaymentNumber(String.format(Locale.ROOT, "PAY-%04d", payments.countByProjectId(projectId) + 1));
        payment.setStatus(SupplierPayment.RECORDED);
        payment.setPartnerId(supplier.partnerId());
        payment.setPartnerName(supplier.partnerName());
        payment.setPaidOn(request.paidOn());
        payment.setAmount(amount);
        payment.setMethod(method);
        payment.setReference(text(request.reference(), "reference", MAX_REFERENCE));
        payment.setNote(text(request.note(), "note", MAX_NOTE));
        payment.setRequestId(requestId);
        payment.setCreatedBy(access.requireCurrentUserId());
        payment.setCreatedAt(now());
        payments.saveAndFlush(payment);
        // An offset names the return credits it settles with (ADR-068 decision 2).
        returnCredits.use(payment, request.credits(), Boolean.TRUE.equals(request.confirmSeparate()));
        allocate(payment, request.allocations(), requestId, amount);
        return responses(List.of(payment)).get(0);
    }

    /** Puts what is left of a payment on purchase invoices (ADR-058 decision 5); the same request id changes nothing more. */
    @Transactional
    public SupplierPaymentResponse apply(String paymentId, PaymentApplyRequest request) {
        SupplierPayment payment = lockedPayment(paymentId);
        String requestId = text(required(request == null ? null : request.requestId(), "requestId"), "requestId", MAX_REQUEST_ID);
        if (allocations.existsByPaymentIdAndRequestId(paymentId, requestId)) {
            return responses(List.of(payment)).get(0);
        }
        if (!SupplierPayment.RECORDED.equals(payment.getStatus())) {
            throw new BusinessException(ErrorCode.CONFLICT, payment.getPaymentNumber() + " is cancelled.");
        }
        BigDecimal left = payment.getAmount().subtract(sum(allocations.findAllByPaymentIdIn(List.of(paymentId)).stream()
            .filter(SupplierPaymentAllocation::live).toList()))
            .subtract(credits.refundedByPayment(List.of(paymentId)).getOrDefault(paymentId, BigDecimal.ZERO));
        if (left.signum() <= 0) {
            throw new BusinessException(ErrorCode.CONFLICT, payment.getPaymentNumber() + " is all on invoices already.");
        }
        if (allocate(payment, request.allocations(), requestId, left).isEmpty()) {
            throw new BusinessException(ErrorCode.CONFLICT, "No invoice of " + payment.getPartnerName() + " has anything left to pay.");
        }
        return responses(List.of(payment)).get(0);
    }

    /**
     * Takes money of the payment back off one purchase invoice, where it stays on no invoice to be put on another (ADR-092).
     * The rows it was put on with are marked released, never rewritten; what stays on the invoice goes on a new row. It moves no
     * money, so the journal has nothing for it. The same request id releases nothing more.
     */
    @Transactional
    public SupplierPaymentResponse release(String paymentId, PaymentReleaseRequest request) {
        SupplierPayment payment = lockedPayment(paymentId);
        String requestId = text(required(request == null ? null : request.requestId(), "requestId"), "requestId", MAX_REQUEST_ID);
        String invoiceId = required(request.invoiceId(), "invoiceId");
        List<SupplierPaymentRelease> earlier = released.findAllByProjectIdAndRequestId(payment.getProjectId(), requestId);
        if (!earlier.isEmpty()) {
            if (earlier.stream().noneMatch(one -> one.getPaymentId().equals(paymentId) && one.getInvoiceId().equals(invoiceId))) {
                throw new BusinessException(ErrorCode.CONFLICT, "This request id already released something else.");
            }
            return responses(List.of(payment)).get(0);
        }
        PurchaseInvoice invoice = invoices.findById(invoiceId).filter(one -> one.getProjectId().equals(payment.getProjectId()))
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        if (!SupplierPayment.RECORDED.equals(payment.getStatus())) {
            throw new BusinessException(ErrorCode.CONFLICT, payment.getPaymentNumber() + " is cancelled.");
        }
        // The latest put on comes off first.
        List<SupplierPaymentAllocation> rows = allocations.findAllByPaymentIdIn(List.of(paymentId)).stream()
            .filter(one -> one.live() && one.getInvoiceId().equals(invoiceId))
            .sorted(Comparator.comparing(SupplierPaymentAllocation::getCreatedAt)
                .thenComparing(SupplierPaymentAllocation::getAllocationId).reversed())
            .toList();
        BigDecimal there = sum(rows);
        BigDecimal amount = request.amount() == null ? there : Allocations.won(request.amount());
        if (request.amount() != null && amount == null) {
            throw bad("amount is whole won, more than 0.");
        }
        if (there.signum() == 0 || amount.compareTo(there) > 0) {
            throw new BusinessException(ErrorCode.CONFLICT, "Only " + there.toPlainString() + " of " + payment.getPaymentNumber()
                + " is on " + invoice.getInvoiceNumber() + ".");
        }
        OffsetDateTime at = now();
        SupplierPaymentRelease release = new SupplierPaymentRelease();
        release.setReleaseId(ids.generate());
        release.setProjectId(payment.getProjectId());
        release.setPaymentId(paymentId);
        release.setInvoiceId(invoiceId);
        release.setAmount(amount);
        release.setRequestId(requestId);
        release.setCreatedBy(access.requireCurrentUserId());
        release.setCreatedAt(at);
        released.save(release);
        BigDecimal left = amount;
        for (SupplierPaymentAllocation row : rows) {
            if (left.signum() <= 0) {
                break;
            }
            row.setReleasedAt(at);
            allocations.saveAndFlush(row);
            if (row.getAmount().compareTo(left) > 0) {
                SupplierPaymentAllocation stays = new SupplierPaymentAllocation();
                stays.setAllocationId(ids.generate());
                stays.setProjectId(row.getProjectId());
                stays.setPaymentId(paymentId);
                stays.setInvoiceId(invoiceId);
                stays.setAmount(row.getAmount().subtract(left));
                // Its own request id: the released row keeps the one it came with.
                stays.setRequestId(release.getReleaseId());
                stays.setCreatedBy(row.getCreatedBy());
                stays.setCreatedAt(row.getCreatedAt());
                allocations.saveAndFlush(stays);
            }
            left = left.subtract(row.getAmount());
        }
        return responses(List.of(payment)).get(0);
    }

    /** Cancels a payment, saying why; what it paid is owed again. A repeat answers it as it is (ADR-058 decision 7). */
    @Transactional
    public SupplierPaymentResponse cancel(String paymentId, PaymentCancelRequest request) {
        SupplierPayment payment = lockedPayment(paymentId);
        if (SupplierPayment.CANCELLED.equals(payment.getStatus())) {
            return responses(List.of(payment)).get(0);
        }
        closedMonths.requireOpen(payment.getProjectId(), payment.getPaidOn());
        String reason = request == null ? null : text(request.reason(), "reason", MAX_NOTE);
        if (reason == null) {
            throw bad("Say why the payment is cancelled.");
        }
        if (credits.refundedByPayment(List.of(paymentId)).containsKey(paymentId)) {
            throw new BusinessException(ErrorCode.CONFLICT, "Money of " + payment.getPaymentNumber()
                + " came back from the supplier; cancel the refund first.");
        }
        OffsetDateTime at = now();
        List<SupplierPaymentAllocation> live = allocations.findAllByPaymentIdIn(List.of(paymentId)).stream().filter(SupplierPaymentAllocation::live).toList();
        live.forEach(one -> one.setReleasedAt(at));
        allocations.saveAllAndFlush(live);
        returnCredits.release(paymentId, at);
        payment.setStatus(SupplierPayment.CANCELLED);
        payment.setCancelledBy(access.requireCurrentUserId());
        payment.setCancelledAt(at);
        payment.setCancelReason(reason);
        payments.saveAndFlush(payment);
        return responses(List.of(payment)).get(0);
    }

    /** The payment, first read once its project's billing lock is held, so it is as the last change left it. */
    private SupplierPayment lockedPayment(String paymentId) {
        String projectId = payments.projectOf(paymentId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(projectId);
        locks.lockKey(BillingLock.of(projectId));
        return payments.findById(paymentId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    }

    /**
     * Puts up to {@code left} of the payment on the supplier's recorded invoices: the ones that fall due first when none are named,
     * none for an empty list, or those named, each at most its balance. Runs under the project's billing lock.
     */
    private List<SupplierPaymentAllocation> allocate(SupplierPayment payment, List<AllocationRequest> wanted, String requestId, BigDecimal left) {
        List<PurchaseInvoice> theirs = invoices.findAllByProjectId(payment.getProjectId()).stream()
            .filter(one -> PurchaseInvoice.RECORDED.equals(one.getStatus()) && payment.getPartnerId().equals(one.getPartnerId()))
            .toList();
        Map<String, BigDecimal> paid = allocations.findAllByInvoiceIdInAndReleasedAtIsNull(theirs.stream().map(PurchaseInvoice::getInvoiceId).toList())
            .stream().collect(Collectors.groupingBy(SupplierPaymentAllocation::getInvoiceId,
                Collectors.reducing(BigDecimal.ZERO, SupplierPaymentAllocation::getAmount, BigDecimal::add)));
        Map<String, BigDecimal> credited = credits.byInvoice(theirs.stream().map(PurchaseInvoice::getInvoiceId).toList());
        Map<String, Allocations.Open> open = theirs.stream()
            .map(one -> new Allocations.Open(one.getInvoiceId(), one.getInvoiceNumber(), one.getDueDate(),
                one.getTotalAmount().subtract(paid.getOrDefault(one.getInvoiceId(), BigDecimal.ZERO))
                    .subtract(credited.getOrDefault(one.getInvoiceId(), BigDecimal.ZERO))))
            .collect(Collectors.toMap(Allocations.Open::invoiceId, Function.identity()));
        List<Allocations.Share> shares = wanted == null ? Allocations.fill(List.copyOf(open.values()), left) : named(payment, wanted, open, left);
        OffsetDateTime at = now();
        String by = access.requireCurrentUserId();
        List<SupplierPaymentAllocation> rows = shares.stream().map(share -> {
            SupplierPaymentAllocation row = new SupplierPaymentAllocation();
            row.setAllocationId(ids.generate());
            row.setProjectId(payment.getProjectId());
            row.setPaymentId(payment.getPaymentId());
            row.setInvoiceId(share.invoiceId());
            row.setAmount(share.amount());
            row.setRequestId(requestId);
            row.setCreatedBy(by);
            row.setCreatedAt(at);
            return row;
        }).toList();
        return allocations.saveAllAndFlush(rows);
    }

    private List<Allocations.Share> named(SupplierPayment payment, List<AllocationRequest> wanted, Map<String, Allocations.Open> open,
                                          BigDecimal left) {
        if (wanted.size() > MAX_ALLOCATIONS) {
            throw bad("A payment goes on at most " + MAX_ALLOCATIONS + " invoices at a time.");
        }
        Set<String> seen = new HashSet<>();
        List<Allocations.Share> shares = new ArrayList<>();
        BigDecimal total = BigDecimal.ZERO;
        for (AllocationRequest one : wanted) {
            String invoiceId = required(one == null ? null : one.invoiceId(), "invoiceId");
            if (!seen.add(invoiceId)) {
                throw bad("Name each invoice once.");
            }
            Allocations.Open invoice = open.get(invoiceId);
            if (invoice == null) {
                throw bad("Choose recorded purchase invoices of " + payment.getPartnerName() + " in this project.");
            }
            BigDecimal amount = Allocations.won(one.amount());
            if (amount == null) {
                throw bad("Each amount is whole won, more than 0.");
            }
            if (amount.compareTo(invoice.balance()) > 0) {
                throw new BusinessException(ErrorCode.CONFLICT, invoice.invoiceNumber() + " has " + invoice.balance().toPlainString()
                    + " left to pay, less than " + amount.toPlainString() + ".");
            }
            total = total.add(amount);
            shares.add(new Allocations.Share(invoiceId, amount));
        }
        if (total.compareTo(left) > 0) {
            throw bad("The amounts add up to " + total.toPlainString() + ", more than the " + left.toPlainString() + " of "
                + payment.getPaymentNumber() + " that is on no invoice.");
        }
        return shares;
    }

    List<SupplierPaymentResponse> responses(List<SupplierPayment> found) {
        if (found.isEmpty()) {
            return List.of();
        }
        List<String> foundIds = found.stream().map(SupplierPayment::getPaymentId).toList();
        Map<String, List<SupplierPaymentAllocation>> allocationsOf = InBatches.of(foundIds, allocations::findAllByPaymentIdIn).stream()
            .collect(Collectors.groupingBy(SupplierPaymentAllocation::getPaymentId));
        Set<String> invoiceIds = allocationsOf.values().stream().flatMap(List::stream).map(SupplierPaymentAllocation::getInvoiceId)
            .collect(Collectors.toSet());
        Map<String, String> numbers = InBatches.of(invoiceIds, invoices::findAllById).stream()
            .collect(Collectors.toMap(PurchaseInvoice::getInvoiceId, PurchaseInvoice::getInvoiceNumber));
        Map<String, List<SupplierPaymentCredit>> creditsOf = InBatches.of(foundIds, creditUses::findAllByPaymentIdIn).stream()
            .collect(Collectors.groupingBy(SupplierPaymentCredit::getPaymentId));
        Map<String, CreditView> creditViews = creditsOf.isEmpty() ? Map.of()
            : creditQuery.find(found.get(0).getProjectId(), creditsOf.values().stream().flatMap(List::stream)
                .map(SupplierPaymentCredit::getReturnId).distinct().toList()).stream()
                .collect(Collectors.toMap(CreditView::returnId, Function.identity()));
        Map<String, BigDecimal> refundedOf = credits.refundedByPayment(foundIds);
        return found.stream().map(one -> {
            List<SupplierPaymentAllocation> rows = allocationsOf.getOrDefault(one.getPaymentId(), List.of()).stream()
                .sorted(Comparator.comparing(SupplierPaymentAllocation::getCreatedAt)
                    .thenComparing(row -> numbers.getOrDefault(row.getInvoiceId(), ""), DocumentNumbers.ORDER)).toList();
            BigDecimal allocated = sum(rows.stream().filter(SupplierPaymentAllocation::live).toList());
            boolean recorded = SupplierPayment.RECORDED.equals(one.getStatus());
            BigDecimal refunded = refundedOf.getOrDefault(one.getPaymentId(), BigDecimal.ZERO);
            return new SupplierPaymentResponse(one.getPaymentId(), one.getProjectId(), one.getPaymentNumber(), one.getStatus(),
                one.getPartnerId(), one.getPartnerName(), one.getPaidOn(), one.getAmount(), allocated,
                recorded ? one.getAmount().subtract(allocated).subtract(refunded) : BigDecimal.ZERO, one.getMethod(), one.getReference(), one.getNote(),
                rows.stream().map(row -> new SupplierPaymentResponse.Allocation(row.getAllocationId(), row.getInvoiceId(),
                    numbers.get(row.getInvoiceId()), row.getAmount(), row.live(), row.getCreatedAt())).toList(),
                one.getCreatedBy(), one.getCreatedAt(), one.getCancelledBy(), one.getCancelledAt(), one.getCancelReason(),
                creditsOf.getOrDefault(one.getPaymentId(), List.of()).stream().map(use -> {
                    var view = creditViews.get(use.getReturnId());
                    return new SupplierPaymentResponse.CreditUse(use.getReturnId(), view == null ? null : view.orderNumber(),
                        view == null ? null : view.creditNote(), use.getAmount(), use.live());
                }).toList(), refunded);
        }).toList();
    }

    private static BigDecimal sum(List<SupplierPaymentAllocation> rows) {
        return rows.stream().map(SupplierPaymentAllocation::getAmount).reduce(BigDecimal.ZERO, BigDecimal::add);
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
