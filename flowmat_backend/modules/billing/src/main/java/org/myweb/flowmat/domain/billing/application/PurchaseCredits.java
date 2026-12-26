package org.myweb.flowmat.domain.billing.application;

import org.myweb.flowmat.domain.billing.domain.entity.PurchaseCreditNote;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierRefund;
import org.myweb.flowmat.domain.billing.repository.PurchaseCreditNoteRepository;
import org.myweb.flowmat.domain.billing.repository.SupplierRefundRepository;
import java.math.BigDecimal;
import java.util.Collection;
import java.util.Map;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.global.util.InBatches;
import org.springframework.stereotype.Component;

/** What recorded credit notes took off purchase invoices, and recorded refunds out of supplier payments (ADR-107). */
@Component
@RequiredArgsConstructor
class PurchaseCredits {
    private final PurchaseCreditNoteRepository creditNotes;
    private final SupplierRefundRepository refunds;

    Map<String, BigDecimal> byInvoice(Collection<String> invoiceIds) {
        return InBatches.of(invoiceIds, batch -> creditNotes.findAllByInvoiceIdInAndStatus(batch, PurchaseCreditNote.RECORDED)).stream()
            .collect(Collectors.groupingBy(PurchaseCreditNote::getInvoiceId,
                Collectors.reducing(BigDecimal.ZERO, PurchaseCreditNote::getTotalAmount, BigDecimal::add)));
    }

    Map<String, BigDecimal> refundedByPayment(Collection<String> paymentIds) {
        return InBatches.of(paymentIds, batch -> refunds.findAllByPaymentIdInAndStatus(batch, SupplierRefund.RECORDED)).stream()
            .collect(Collectors.groupingBy(SupplierRefund::getPaymentId,
                Collectors.reducing(BigDecimal.ZERO, SupplierRefund::getAmount, BigDecimal::add)));
    }
}
