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
import org.myweb.flowmat.domain.billing.api.dto.request.CustomerPaymentRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.PaymentApplyRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.PaymentCancelRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.PaymentReleaseRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.CustomerPaymentResponse;
import org.myweb.flowmat.domain.billing.domain.entity.CustomerPayment;
import org.myweb.flowmat.domain.billing.domain.entity.PaymentAllocation;
import org.myweb.flowmat.domain.billing.domain.entity.PaymentRelease;
import org.myweb.flowmat.domain.billing.domain.entity.SalesInvoice;
import org.myweb.flowmat.domain.billing.repository.CustomerPaymentRepository;
import org.myweb.flowmat.domain.billing.repository.PaymentAllocationRepository;
import org.myweb.flowmat.domain.billing.repository.PaymentReleaseRepository;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerBilling;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.myweb.flowmat.global.util.InBatches;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Money received from customers and put on their sales invoices (docs/architecture/adr/ADR-057-customer-payments.md). Amounts are
 * whole won. An invoice's live allocations add up to at most its total and a payment's to at most its amount, checked under the
 * project's billing lock. A payment is cancelled, never changed; cancelling it releases what it paid.
 */
@Service
@RequiredArgsConstructor
public class CustomerPaymentService {
    public static final Set<String> METHODS = Set.of("bank_transfer", "cash", "card", "bill", "other");
    private static final int MAX_ALLOCATIONS = 200;
    private static final int MAX_NOTE = 500;
    private static final int MAX_REFERENCE = 100;
    private static final int MAX_REQUEST_ID = 100;

    private final CustomerPaymentRepository payments;
    private final PaymentAllocationRepository allocations;
    private final SalesInvoiceRepository invoices;
    private final InvoiceCredits invoiceCredits;
    private final PaymentRefunds refunds;
    private final AllocationReleases releases;
    private final PaymentReleaseRepository released;
    private final PartnerQuery partners;
    private final ClosedMonths closedMonths;
    private final ProjectAccess access;
    private final IdGenerator ids;

    /** Newest number first; a customer keeps only theirs. */
    @Transactional(readOnly = true)
    public List<CustomerPaymentResponse> list(String projectId, String partnerId) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        List<CustomerPayment> found = payments.findAllByProjectId(project).stream()
            .filter(one -> partnerId == null || partnerId.isBlank() || partnerId.trim().equals(one.getPartnerId()))
            .sorted(Comparator.comparing(CustomerPayment::getPaymentNumber, DocumentNumbers.ORDER).reversed())
            .toList();
        return responses(found);
    }

    @Transactional(readOnly = true)
    public CustomerPaymentResponse get(String paymentId) {
        CustomerPayment payment = payments.findById(paymentId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectReadAccess(payment.getProjectId());
        return responses(List.of(payment)).get(0);
    }

    /**
     * Records money from one customer and puts it on their invoices (ADR-057 decisions 1-3). The same request id answers the
     * payment it already recorded, so a repeat after a lost answer records nothing more.
     */
    @Transactional
    public CustomerPaymentResponse record(CustomerPaymentRequest request) {
        if (request == null) {
            throw bad("Send the payment.");
        }
        String projectId = required(request.projectId(), "projectId");
        access.requireProjectWriteAccess(projectId);
        String requestId = text(required(request.requestId(), "requestId"), "requestId", MAX_REQUEST_ID);
        invoices.lockKey(BillingLock.of(projectId));
        CustomerPayment earlier = payments.findByProjectIdAndRequestId(projectId, requestId).orElse(null);
        if (earlier != null) {
            return responses(List.of(earlier)).get(0);
        }
        PartnerBilling customer = partners.billingDetails(projectId, required(request.partnerId(), "partnerId"))
            .filter(PartnerBilling::customer)
            .orElseThrow(() -> bad("Choose a customer of this project."));
        if (request.receivedOn() == null) {
            throw bad("receivedOn is required.");
        }
        closedMonths.requireOpen(projectId, request.receivedOn());
        BigDecimal amount = Allocations.won(request.amount());
        if (amount == null) {
            throw bad("amount is whole won, more than 0 and at most " + Allocations.MAX_AMOUNT.toPlainString() + ".");
        }
        String method = request.method() == null ? null : request.method().trim().toLowerCase(Locale.ROOT);
        if (method == null || !METHODS.contains(method)) {
            throw bad("method is bank_transfer, cash, card, bill or other.");
        }
        CustomerPayment payment = new CustomerPayment();
        payment.setPaymentId(ids.generate());
        payment.setProjectId(projectId);
        payment.setPaymentNumber(String.format(Locale.ROOT, "RCV-%04d", payments.countByProjectId(projectId) + 1));
        payment.setStatus(CustomerPayment.RECORDED);
        payment.setPartnerId(customer.partnerId());
        payment.setPartnerName(customer.partnerName());
        payment.setReceivedOn(request.receivedOn());
        payment.setAmount(amount);
        payment.setMethod(method);
        payment.setReference(text(request.reference(), "reference", MAX_REFERENCE));
        payment.setNote(text(request.note(), "note", MAX_NOTE));
        payment.setRequestId(requestId);
        payment.setCreatedBy(access.requireCurrentUserId());
        payment.setCreatedAt(now());
        payments.saveAndFlush(payment);
        allocate(payment, request.allocations(), requestId, amount);
        return responses(List.of(payment)).get(0);
    }

    /** Puts what is left of a payment on invoices (ADR-057 decision 3); the same request id changes nothing more. */
    @Transactional
    public CustomerPaymentResponse apply(String paymentId, PaymentApplyRequest request) {
        CustomerPayment payment = lockedPayment(paymentId);
        String requestId = text(required(request == null ? null : request.requestId(), "requestId"), "requestId", MAX_REQUEST_ID);
        if (allocations.existsByPaymentIdAndRequestId(paymentId, requestId)) {
            return responses(List.of(payment)).get(0);
        }
        if (!CustomerPayment.RECORDED.equals(payment.getStatus())) {
            throw new BusinessException(ErrorCode.CONFLICT, payment.getPaymentNumber() + " is cancelled.");
        }
        BigDecimal left = payment.getAmount().subtract(sum(allocations.findAllByPaymentIdIn(List.of(paymentId)).stream()
            .filter(PaymentAllocation::live).toList())).subtract(refunds.byPayment(List.of(paymentId)).getOrDefault(paymentId, BigDecimal.ZERO));
        if (left.signum() <= 0) {
            throw new BusinessException(ErrorCode.CONFLICT, payment.getPaymentNumber() + " is all on invoices already.");
        }
        if (allocate(payment, request.allocations(), requestId, left).isEmpty()) {
            throw new BusinessException(ErrorCode.CONFLICT, "No invoice of " + payment.getPartnerName() + " has anything left to pay.");
        }
        return responses(List.of(payment)).get(0);
    }

    /**
     * Takes money of the payment back off one invoice, where it stays on no invoice to be put on another or refunded (ADR-092).
     * The same request id releases nothing more.
     */
    @Transactional
    public CustomerPaymentResponse release(String paymentId, PaymentReleaseRequest request) {
        CustomerPayment payment = lockedPayment(paymentId);
        String requestId = text(required(request == null ? null : request.requestId(), "requestId"), "requestId", MAX_REQUEST_ID);
        String invoiceId = required(request.invoiceId(), "invoiceId");
        List<PaymentRelease> earlier = released.findAllByProjectIdAndRequestId(payment.getProjectId(), requestId);
        if (!earlier.isEmpty()) {
            if (earlier.stream().noneMatch(one -> one.getPaymentId().equals(paymentId) && one.getInvoiceId().equals(invoiceId))) {
                throw new BusinessException(ErrorCode.CONFLICT, "This request id already released something else.");
            }
            return responses(List.of(payment)).get(0);
        }
        SalesInvoice invoice = invoices.findById(invoiceId).filter(one -> one.getProjectId().equals(payment.getProjectId()))
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        BigDecimal amount = request.amount() == null ? releases.onInvoice(paymentId, invoiceId) : Allocations.won(request.amount());
        if (amount == null) {
            throw bad("amount is whole won, more than 0.");
        }
        releases.release(payment, invoiceId, invoice.getInvoiceNumber(), amount, requestId, null, access.requireCurrentUserId());
        return responses(List.of(payment)).get(0);
    }

    /** Cancels a payment, saying why; what it paid is owed again. A repeat answers it as it is (ADR-057 decision 6). */
    @Transactional
    public CustomerPaymentResponse cancel(String paymentId, PaymentCancelRequest request) {
        CustomerPayment payment = lockedPayment(paymentId);
        if (CustomerPayment.CANCELLED.equals(payment.getStatus())) {
            return responses(List.of(payment)).get(0);
        }
        closedMonths.requireOpen(payment.getProjectId(), payment.getReceivedOn());
        String reason = request == null ? null : text(request.reason(), "reason", MAX_NOTE);
        if (reason == null) {
            throw bad("Say why the payment is cancelled.");
        }
        if (refunds.byPayment(List.of(paymentId)).getOrDefault(paymentId, BigDecimal.ZERO).signum() > 0) {
            throw new BusinessException(ErrorCode.CONFLICT, "Some of " + payment.getPaymentNumber()
                + " was refunded; cancel the refund first (ADR-076).");
        }
        OffsetDateTime at = now();
        List<PaymentAllocation> live = allocations.findAllByPaymentIdIn(List.of(paymentId)).stream().filter(PaymentAllocation::live).toList();
        live.forEach(one -> one.setReleasedAt(at));
        allocations.saveAllAndFlush(live);
        payment.setStatus(CustomerPayment.CANCELLED);
        payment.setCancelledBy(access.requireCurrentUserId());
        payment.setCancelledAt(at);
        payment.setCancelReason(reason);
        payments.saveAndFlush(payment);
        return responses(List.of(payment)).get(0);
    }

    /** The payment, first read once its project's billing lock is held, so it is as the last change left it. */
    private CustomerPayment lockedPayment(String paymentId) {
        String projectId = payments.projectOf(paymentId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(projectId);
        invoices.lockKey(BillingLock.of(projectId));
        return payments.findById(paymentId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    }

    /**
     * Puts up to {@code left} of the payment on the customer's issued invoices: the ones that fall due first when none are named,
     * none for an empty list, or those named, each at most its balance. Runs under the project's billing lock.
     */
    private List<PaymentAllocation> allocate(CustomerPayment payment, List<AllocationRequest> wanted, String requestId, BigDecimal left) {
        List<SalesInvoice> theirs = invoices.findAllByProjectId(payment.getProjectId()).stream()
            .filter(one -> SalesInvoice.ISSUED.equals(one.getStatus()) && payment.getPartnerId().equals(one.getPartnerId()))
            .toList();
        Map<String, BigDecimal> paid = allocations.findAllByInvoiceIdInAndReleasedAtIsNull(theirs.stream().map(SalesInvoice::getInvoiceId).toList())
            .stream().collect(Collectors.groupingBy(PaymentAllocation::getInvoiceId,
                Collectors.reducing(BigDecimal.ZERO, PaymentAllocation::getAmount, BigDecimal::add)));
        // What a credit note took off is not owed (ADR-070 decision 4).
        Map<String, BigDecimal> credited = invoiceCredits.byInvoice(theirs.stream().map(SalesInvoice::getInvoiceId).toList());
        Map<String, Allocations.Open> open = theirs.stream()
            .map(one -> new Allocations.Open(one.getInvoiceId(), one.getInvoiceNumber(), one.getDueDate(),
                one.getTotalAmount().subtract(paid.getOrDefault(one.getInvoiceId(), BigDecimal.ZERO))
                    .subtract(credited.getOrDefault(one.getInvoiceId(), BigDecimal.ZERO))))
            .collect(Collectors.toMap(Allocations.Open::invoiceId, Function.identity()));
        List<Allocations.Share> shares = wanted == null ? Allocations.fill(List.copyOf(open.values()), left) : named(payment, wanted, open, left);
        OffsetDateTime at = now();
        String by = access.requireCurrentUserId();
        List<PaymentAllocation> rows = shares.stream().map(share -> {
            PaymentAllocation row = new PaymentAllocation();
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

    private List<Allocations.Share> named(CustomerPayment payment, List<AllocationRequest> wanted, Map<String, Allocations.Open> open,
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
                throw bad("Choose issued invoices of " + payment.getPartnerName() + " in this project.");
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

    List<CustomerPaymentResponse> responses(List<CustomerPayment> found) {
        if (found.isEmpty()) {
            return List.of();
        }
        List<String> foundIds = found.stream().map(CustomerPayment::getPaymentId).toList();
        Map<String, List<PaymentAllocation>> allocationsOf = InBatches.of(foundIds, allocations::findAllByPaymentIdIn).stream()
            .collect(Collectors.groupingBy(PaymentAllocation::getPaymentId));
        Set<String> invoiceIds = allocationsOf.values().stream().flatMap(List::stream).map(PaymentAllocation::getInvoiceId)
            .collect(Collectors.toSet());
        Map<String, String> numbers = InBatches.of(invoiceIds, invoices::findAllById).stream()
            .collect(Collectors.toMap(SalesInvoice::getInvoiceId, SalesInvoice::getInvoiceNumber));
        Map<String, BigDecimal> refundedOf = refunds.byPayment(foundIds);
        return found.stream().map(one -> {
            List<PaymentAllocation> rows = allocationsOf.getOrDefault(one.getPaymentId(), List.of()).stream()
                .sorted(Comparator.comparing(PaymentAllocation::getCreatedAt)
                    .thenComparing(row -> numbers.getOrDefault(row.getInvoiceId(), ""), DocumentNumbers.ORDER)).toList();
            BigDecimal allocated = sum(rows.stream().filter(PaymentAllocation::live).toList());
            BigDecimal refunded = refundedOf.getOrDefault(one.getPaymentId(), BigDecimal.ZERO);
            boolean recorded = CustomerPayment.RECORDED.equals(one.getStatus());
            return new CustomerPaymentResponse(one.getPaymentId(), one.getProjectId(), one.getPaymentNumber(), one.getStatus(),
                one.getPartnerId(), one.getPartnerName(), one.getReceivedOn(), one.getAmount(), allocated,
                recorded ? one.getAmount().subtract(allocated).subtract(refunded) : BigDecimal.ZERO, one.getMethod(), one.getReference(), one.getNote(),
                rows.stream().map(row -> new CustomerPaymentResponse.Allocation(row.getAllocationId(), row.getInvoiceId(),
                    numbers.get(row.getInvoiceId()), row.getAmount(), row.live(), row.getCreatedAt())).toList(),
                one.getCreatedBy(), one.getCreatedAt(), one.getCancelledBy(), one.getCancelledAt(), one.getCancelReason(), refunded);
        }).toList();
    }

    private static BigDecimal sum(List<PaymentAllocation> rows) {
        return rows.stream().map(PaymentAllocation::getAmount).reduce(BigDecimal.ZERO, BigDecimal::add);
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
