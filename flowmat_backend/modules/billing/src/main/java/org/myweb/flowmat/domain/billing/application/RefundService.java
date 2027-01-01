package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.InvoiceCancelRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.RefundRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.RefundPageResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.RefundResponse;
import org.myweb.flowmat.domain.billing.domain.entity.CustomerPayment;
import org.myweb.flowmat.domain.billing.domain.entity.CustomerRefund;
import org.myweb.flowmat.domain.billing.domain.entity.PaymentAllocation;
import org.myweb.flowmat.domain.billing.repository.CustomerPaymentRepository;
import org.myweb.flowmat.domain.billing.repository.CustomerRefundRepository;
import org.myweb.flowmat.domain.billing.repository.PaymentAllocationRepository;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.paging.KeysetCursor;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 고객 환불(docs/architecture/adr/ADR-076-customer-refunds.md): 기록한 입금 가운데 어느 전표에도 없는 돈을 돌려준다. 그 입금에 남은
 * 돈까지, 프로젝트의 청구 잠금 안에서. 같은 request id는 이미 한 환불로 답하고, 취소하면 그 돈은 다시 입금에 남는다.
 */
@Service
@RequiredArgsConstructor
public class RefundService {
    static final Set<String> METHODS = Set.of("bank_transfer", "cash", "other");
    private static final int MAX_NOTE = 500;
    private static final int MAX_REQUEST_ID = 100;

    private final CustomerRefundRepository refunds;
    private final CustomerPaymentRepository payments;
    private final PaymentAllocationRepository allocations;
    private final PaymentRefunds paymentRefunds;
    private final SalesInvoiceRepository invoices;
    private final ClosedMonths closedMonths;
    private final ProjectAccess access;
    private final IdGenerator ids;

    /** 프로젝트의 환불, 최근 번호부터. */
    @Transactional(readOnly = true)
    public List<RefundResponse> list(String projectId) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        return responses(refunds.findAllByProjectId(project).stream()
            .sorted(Comparator.comparing(CustomerRefund::getRefundNumber, DocumentNumbers.ORDER).reversed()).toList());
    }

    /**
     * A page, newest first (docs/architecture/adr/ADR-103-list-paging.md).
     *
     * @param text in the refund's or the payment's number, the customer or the reason, ignoring case
     */
    @Transactional(readOnly = true)
    public RefundPageResponse search(String projectId, String text, Integer limit, String cursor) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        int size = KeysetCursor.limit(limit);
        Specification<CustomerRefund> spec = RefundPages.matching(project, CustomerPayment.class, text, KeysetCursor.decode(cursor));
        KeysetCursor.Page<CustomerRefund> page = KeysetCursor.page(
            refunds.findBy(spec, found -> found.sortBy(RefundPages.NEWEST_FIRST).limit(size + 1).all()),
            size, one -> new KeysetCursor(one.getCreatedAt(), one.getRefundId()));
        return new RefundPageResponse(responses(page.rows()), page.nextCursor());
    }

    @Transactional
    public RefundResponse refund(RefundRequest request) {
        if (request == null) {
            throw bad("Send the refund.");
        }
        String paymentId = required(request.paymentId(), "paymentId");
        CustomerPayment payment = payments.findById(paymentId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        String projectId = payment.getProjectId();
        access.requireProjectWriteAccess(projectId);
        String requestId = text(required(request.requestId(), "requestId"), "requestId", MAX_REQUEST_ID);
        invoices.lockKey(BillingLock.of(projectId));
        CustomerRefund earlier = refunds.findByProjectIdAndRequestId(projectId, requestId).orElse(null);
        if (earlier != null) {
            if (!earlier.getPaymentId().equals(paymentId)) {
                throw new BusinessException(ErrorCode.CONFLICT, "This request id already refunded another payment.");
            }
            return responses(List.of(earlier)).get(0);
        }
        payment = payments.findById(paymentId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        if (!CustomerPayment.RECORDED.equals(payment.getStatus())) {
            throw new BusinessException(ErrorCode.CONFLICT, payment.getPaymentNumber() + " is cancelled.");
        }
        if (request.refundedOn() == null) {
            throw bad("refundedOn is required.");
        }
        closedMonths.requireOpen(projectId, request.refundedOn());
        if (request.refundedOn().isBefore(payment.getReceivedOn())) {
            throw bad("refundedOn cannot be before " + payment.getPaymentNumber() + " came in on " + payment.getReceivedOn() + ".");
        }
        String method = request.method() == null ? null : request.method().trim().toLowerCase(Locale.ROOT);
        if (method == null || !METHODS.contains(method)) {
            throw bad("method is bank_transfer, cash or other.");
        }
        String reason = text(request.reason(), "reason", MAX_NOTE);
        if (reason == null) {
            throw bad("Say why the money goes back.");
        }
        BigDecimal allocated = allocations.findAllByPaymentIdIn(List.of(paymentId)).stream().filter(PaymentAllocation::live)
            .map(PaymentAllocation::getAmount).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal left = payment.getAmount().subtract(allocated)
            .subtract(paymentRefunds.byPayment(List.of(paymentId)).getOrDefault(paymentId, BigDecimal.ZERO));
        if (left.signum() <= 0) {
            throw new BusinessException(ErrorCode.CONFLICT, "Nothing of " + payment.getPaymentNumber()
                + " is left off invoices to refund; release it from an invoice first.");
        }
        BigDecimal amount = request.amount() == null ? left : Allocations.won(request.amount());
        if (amount == null) {
            throw bad("amount is whole won, more than 0.");
        }
        if (amount.compareTo(left) > 0) {
            throw new BusinessException(ErrorCode.CONFLICT, "Only " + left.toPlainString() + " of " + payment.getPaymentNumber()
                + " is on no invoice; refund at most that.");
        }
        CustomerRefund refund = new CustomerRefund();
        refund.setRefundId(ids.generate());
        refund.setProjectId(projectId);
        refund.setPaymentId(paymentId);
        refund.setRefundNumber(String.format(Locale.ROOT, "RF-%04d", refunds.countByProjectId(projectId) + 1));
        refund.setStatus(CustomerRefund.ISSUED);
        refund.setRefundedOn(request.refundedOn());
        refund.setPartnerId(payment.getPartnerId());
        refund.setPartnerName(payment.getPartnerName());
        refund.setAmount(amount);
        refund.setMethod(method);
        refund.setReason(reason);
        refund.setRequestId(requestId);
        refund.setCreatedBy(access.requireCurrentUserId());
        refund.setCreatedAt(now());
        refunds.saveAndFlush(refund);
        return responses(List.of(refund)).get(0);
    }

    /** 환불을 취소한다; 그 돈은 다시 입금에 남는다. 다시 보내면 그대로 답한다. */
    @Transactional
    public RefundResponse cancel(String refundId, InvoiceCancelRequest request) {
        String projectId = refunds.projectOf(refundId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(projectId);
        invoices.lockKey(BillingLock.of(projectId));
        CustomerRefund refund = refunds.findById(refundId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        if (!refund.issued()) {
            return responses(List.of(refund)).get(0);
        }
        closedMonths.requireOpen(projectId, refund.getRefundedOn());
        String reason = request == null ? null : text(request.reason(), "reason", MAX_NOTE);
        if (reason == null) {
            throw bad("Say why the refund is cancelled.");
        }
        refund.setStatus(CustomerRefund.CANCELLED);
        refund.setCancelledBy(access.requireCurrentUserId());
        refund.setCancelledAt(now());
        refund.setCancelReason(reason);
        refunds.saveAndFlush(refund);
        return responses(List.of(refund)).get(0);
    }

    private List<RefundResponse> responses(List<CustomerRefund> found) {
        Map<String, CustomerPayment> paymentOf = found.isEmpty() ? Map.of() : payments.findAllById(
            found.stream().map(CustomerRefund::getPaymentId).distinct().toList()).stream()
            .collect(Collectors.toMap(CustomerPayment::getPaymentId, Function.identity()));
        return found.stream().map(one -> {
            CustomerPayment payment = paymentOf.get(one.getPaymentId());
            return new RefundResponse(one.getRefundId(), one.getProjectId(), one.getRefundNumber(), one.getStatus(), one.getPaymentId(),
                payment == null ? null : payment.getPaymentNumber(), one.getRefundedOn(), one.getPartnerId(), one.getPartnerName(),
                one.getAmount(), one.getMethod(), one.getReason(), one.getCreatedBy(), one.getCreatedAt(), one.getCancelledBy(),
                one.getCancelledAt(), one.getCancelReason());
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
