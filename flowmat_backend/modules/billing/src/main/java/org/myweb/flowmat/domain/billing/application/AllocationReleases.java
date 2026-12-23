package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.Comparator;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.domain.entity.CustomerPayment;
import org.myweb.flowmat.domain.billing.domain.entity.PaymentAllocation;
import org.myweb.flowmat.domain.billing.domain.entity.PaymentRelease;
import org.myweb.flowmat.domain.billing.repository.PaymentAllocationRepository;
import org.myweb.flowmat.domain.billing.repository.PaymentReleaseRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.springframework.stereotype.Component;

/**
 * Takes money of a payment back off an invoice (docs/architecture/adr/ADR-092-payment-release.md). The rows it was put on with
 * are marked released, never rewritten; what stays on the invoice of the last one goes on a new row. It moves no money in or
 * out, so the journal has nothing for it. The caller holds the project's billing lock and has checked access.
 */
@Component
@RequiredArgsConstructor
class AllocationReleases {
    private final PaymentAllocationRepository allocations;
    private final PaymentReleaseRepository releases;
    private final IdGenerator ids;

    /** What is on the invoice from the payment now. */
    BigDecimal onInvoice(String paymentId, String invoiceId) {
        return live(paymentId, invoiceId).stream().map(PaymentAllocation::getAmount).reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    /** Releases {@code amount}, the latest put on first; more than is there is refused. */
    void release(CustomerPayment payment, String invoiceId, String invoiceNumber, BigDecimal amount, String requestId,
                 String creditNoteId, String by) {
        if (!CustomerPayment.RECORDED.equals(payment.getStatus())) {
            throw new BusinessException(ErrorCode.CONFLICT, payment.getPaymentNumber() + " is cancelled.");
        }
        List<PaymentAllocation> rows = live(payment.getPaymentId(), invoiceId);
        BigDecimal there = rows.stream().map(PaymentAllocation::getAmount).reduce(BigDecimal.ZERO, BigDecimal::add);
        if (amount.compareTo(there) > 0 || there.signum() == 0) {
            throw new BusinessException(ErrorCode.CONFLICT, "Only " + there.toPlainString() + " of " + payment.getPaymentNumber()
                + " is on " + invoiceNumber + ".");
        }
        OffsetDateTime at = OffsetDateTime.now().truncatedTo(ChronoUnit.MICROS);
        PaymentRelease release = new PaymentRelease();
        release.setReleaseId(ids.generate());
        release.setProjectId(payment.getProjectId());
        release.setPaymentId(payment.getPaymentId());
        release.setInvoiceId(invoiceId);
        release.setAmount(amount);
        release.setRequestId(requestId);
        release.setCreditNoteId(creditNoteId);
        release.setCreatedBy(by);
        release.setCreatedAt(at);
        releases.save(release);
        BigDecimal left = amount;
        for (PaymentAllocation row : rows) {
            if (left.signum() <= 0) {
                break;
            }
            row.setReleasedAt(at);
            allocations.saveAndFlush(row);
            if (row.getAmount().compareTo(left) > 0) {
                PaymentAllocation stays = new PaymentAllocation();
                stays.setAllocationId(ids.generate());
                stays.setProjectId(row.getProjectId());
                stays.setPaymentId(row.getPaymentId());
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
    }

    private List<PaymentAllocation> live(String paymentId, String invoiceId) {
        return allocations.findAllByPaymentIdIn(List.of(paymentId)).stream()
            .filter(one -> one.live() && one.getInvoiceId().equals(invoiceId))
            .sorted(Comparator.comparing(PaymentAllocation::getCreatedAt).thenComparing(PaymentAllocation::getAllocationId).reversed())
            .toList();
    }
}
