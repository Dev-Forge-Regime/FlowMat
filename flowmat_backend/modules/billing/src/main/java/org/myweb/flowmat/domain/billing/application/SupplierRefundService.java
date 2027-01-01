package org.myweb.flowmat.domain.billing.application;

import org.myweb.flowmat.global.util.DocumentNumbers;
import static org.myweb.flowmat.domain.billing.application.Fields.bad;
import static org.myweb.flowmat.domain.billing.application.Fields.conflict;
import static org.myweb.flowmat.domain.billing.application.Fields.now;
import static org.myweb.flowmat.domain.billing.application.Fields.required;
import static org.myweb.flowmat.domain.billing.application.Fields.text;

import jakarta.persistence.criteria.Predicate;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.SupplierRefundRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.SupplierRefundPageResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.SupplierRefundResponse;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPayment;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPaymentAllocation;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierRefund;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.billing.repository.SupplierPaymentAllocationRepository;
import org.myweb.flowmat.domain.billing.repository.SupplierPaymentRepository;
import org.myweb.flowmat.domain.billing.repository.SupplierRefundRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.paging.KeysetCursor;
import org.myweb.flowmat.global.paging.ListPredicates;
import org.myweb.flowmat.global.util.InBatches;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Money a supplier gave back (docs/architecture/adr/ADR-107-purchase-credit-notes.md decisions 9-10): out of what of one payment is
 * on no invoice, under the project's billing lock. Cancelled, never changed.
 */
@Service
@RequiredArgsConstructor
public class SupplierRefundService {
    private static final int MAX_NOTE = 500;
    private static final int MAX_REQUEST_ID = 100;
    private static final Sort NEWEST_FIRST = Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("refundId"));

    private final SupplierRefundRepository refunds;
    private final SupplierPaymentRepository payments;
    private final SupplierPaymentAllocationRepository allocations;
    private final PurchaseCredits credits;
    private final SalesInvoiceRepository locks;
    private final ClosedMonths closedMonths;
    private final ProjectAccess access;
    private final IdGenerator ids;

    /** Newest number first. */
    @Transactional(readOnly = true)
    public List<SupplierRefundResponse> list(String projectId) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        return responses(refunds.findAllByProjectId(project).stream()
            .sorted(Comparator.comparing(SupplierRefund::getRefundNumber, DocumentNumbers.ORDER).reversed()).toList());
    }

    /**
     * A page, newest first (docs/architecture/adr/ADR-103-list-paging.md).
     *
     * @param text in the refund's or the payment's number, the supplier or the reason, ignoring case
     */
    @Transactional(readOnly = true)
    public SupplierRefundPageResponse search(String projectId, String text, Integer limit, String cursor) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        int size = KeysetCursor.limit(limit);
        KeysetCursor after = KeysetCursor.decode(cursor);
        String needle = text == null || text.isBlank() ? null : text.trim();
        Specification<SupplierRefund> spec = (root, query, cb) -> {
            List<Predicate> where = new ArrayList<>();
            where.add(cb.equal(root.get("projectId"), project));
            if (needle != null) {
                where.add(cb.or(ListPredicates.contains(cb, root, needle, "refundNumber", "partnerName", "reason"),
                    ListPredicates.lineContains(cb, query, root, SupplierPayment.class, "paymentId", needle, "paymentNumber")));
            }
            if (after != null) {
                where.add(ListPredicates.after(cb, root, "createdAt", "refundId", after));
            }
            return cb.and(where.toArray(Predicate[]::new));
        };
        KeysetCursor.Page<SupplierRefund> page = KeysetCursor.page(
            refunds.findBy(spec, found -> found.sortBy(NEWEST_FIRST).limit(size + 1).all()),
            size, one -> new KeysetCursor(one.getCreatedAt(), one.getRefundId()));
        return new SupplierRefundPageResponse(responses(page.rows()), page.nextCursor());
    }

    /** Records money given back. The same request id answers the refund it already recorded. */
    @Transactional
    public SupplierRefundResponse record(SupplierRefundRequest request) {
        if (request == null) {
            throw bad("Send the refund.");
        }
        String paymentId = required(request.paymentId(), "paymentId");
        String projectId = payments.projectOf(paymentId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(projectId);
        String requestId = text(required(request.requestId(), "requestId"), "requestId", MAX_REQUEST_ID);
        locks.lockKey(BillingLock.of(projectId));
        SupplierRefund earlier = refunds.findByProjectIdAndRequestId(projectId, requestId).orElse(null);
        if (earlier != null) {
            if (!earlier.getPaymentId().equals(paymentId)) {
                throw conflict("This request id already refunded another payment.");
            }
            return responses(List.of(earlier)).get(0);
        }
        SupplierPayment payment = payments.findById(paymentId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        if (!SupplierPayment.RECORDED.equals(payment.getStatus())) {
            throw conflict(payment.getPaymentNumber() + " is cancelled.");
        }
        if ("offset".equals(payment.getMethod())) {
            throw conflict(payment.getPaymentNumber() + " is an offset; no money went out that could come back.");
        }
        if (request.refundedOn() == null) {
            throw bad("refundedOn is required.");
        }
        closedMonths.requireOpen(projectId, request.refundedOn());
        if (request.refundedOn().isBefore(payment.getPaidOn())) {
            throw bad("refundedOn cannot be before " + payment.getPaymentNumber() + " was paid on " + payment.getPaidOn() + ".");
        }
        String method = request.method() == null ? null : request.method().trim().toLowerCase(Locale.ROOT);
        if (method == null || !RefundService.METHODS.contains(method)) {
            throw bad("method is bank_transfer, cash or other.");
        }
        String reason = text(request.reason(), "reason", MAX_NOTE);
        if (reason == null) {
            throw bad("Say why the money came back.");
        }
        BigDecimal allocated = allocations.findAllByPaymentIdIn(List.of(paymentId)).stream().filter(SupplierPaymentAllocation::live)
            .map(SupplierPaymentAllocation::getAmount).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal left = payment.getAmount().subtract(allocated)
            .subtract(credits.refundedByPayment(List.of(paymentId)).getOrDefault(paymentId, BigDecimal.ZERO));
        if (left.signum() <= 0) {
            throw conflict("Nothing of " + payment.getPaymentNumber() + " is left off invoices to come back; release it from an invoice first.");
        }
        BigDecimal amount = request.amount() == null ? left : Allocations.won(request.amount());
        if (amount == null) {
            throw bad("amount is whole won, more than 0.");
        }
        if (amount.compareTo(left) > 0) {
            throw conflict("Only " + left.toPlainString() + " of " + payment.getPaymentNumber()
                + " is on no invoice; record at most that.");
        }
        SupplierRefund refund = new SupplierRefund();
        refund.setRefundId(ids.generate());
        refund.setProjectId(projectId);
        refund.setPaymentId(paymentId);
        refund.setRefundNumber(String.format(Locale.ROOT, "SRF-%04d", refunds.countByProjectId(projectId) + 1));
        refund.setStatus(SupplierRefund.RECORDED);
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

    /** Cancels a refund; the money is on its payment again. A repeat answers it as it is. */
    @Transactional
    public SupplierRefundResponse cancel(String refundId, String reasonGiven) {
        String projectId = refunds.projectOf(refundId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(projectId);
        locks.lockKey(BillingLock.of(projectId));
        SupplierRefund refund = refunds.findById(refundId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        if (!refund.recorded()) {
            return responses(List.of(refund)).get(0);
        }
        closedMonths.requireOpen(projectId, refund.getRefundedOn());
        String reason = text(reasonGiven, "reason", MAX_NOTE);
        if (reason == null) {
            throw bad("Say why the refund is cancelled.");
        }
        refund.setStatus(SupplierRefund.CANCELLED);
        refund.setCancelledBy(access.requireCurrentUserId());
        refund.setCancelledAt(now());
        refund.setCancelReason(reason);
        refunds.saveAndFlush(refund);
        return responses(List.of(refund)).get(0);
    }

    private List<SupplierRefundResponse> responses(List<SupplierRefund> found) {
        Map<String, SupplierPayment> paymentOf = InBatches.of(found.stream().map(SupplierRefund::getPaymentId).distinct().toList(),
            payments::findAllById).stream().collect(Collectors.toMap(SupplierPayment::getPaymentId, Function.identity()));
        return found.stream().map(one -> new SupplierRefundResponse(one.getRefundId(), one.getProjectId(), one.getRefundNumber(),
            one.getStatus(), one.getPaymentId(), paymentOf.get(one.getPaymentId()).getPaymentNumber(), one.getRefundedOn(),
            one.getPartnerId(), one.getPartnerName(), one.getAmount(), one.getMethod(), one.getReason(), one.getCreatedBy(),
            one.getCreatedAt(), one.getCancelledBy(), one.getCancelledAt(), one.getCancelReason())).toList();
    }
}
