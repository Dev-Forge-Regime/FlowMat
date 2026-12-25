package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.Map;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.domain.entity.SalesCreditNote;
import org.myweb.flowmat.domain.billing.repository.SalesCreditNoteRepository;
import org.myweb.flowmat.global.util.InBatches;
import org.springframework.stereotype.Component;

/**
 * What issued credit notes take off each sales invoice (docs/architecture/adr/ADR-070-sales-credit-notes.md decision 4), so an
 * invoice's balance is its total less live allocations and this, wherever it is worked out. Live write-offs (ADR-075) come off
 * the same way.
 */
@Component
@RequiredArgsConstructor
class InvoiceCredits {
    private final SalesCreditNoteRepository creditNotes;
    private final org.myweb.flowmat.domain.billing.repository.SalesWriteOffRepository writeOffs;

    /** By invoice id; invoices with none are left out. */
    Map<String, BigDecimal> byInvoice(Collection<String> invoiceIds) {
        if (invoiceIds.isEmpty()) {
            return Map.of();
        }
        Map<String, BigDecimal> off = new java.util.HashMap<>(InBatches.of(invoiceIds, creditNotes::findAllByInvoiceIdIn).stream()
            .filter(SalesCreditNote::issued)
            .collect(Collectors.groupingBy(SalesCreditNote::getInvoiceId,
                Collectors.reducing(BigDecimal.ZERO, SalesCreditNote::getTotalAmount, BigDecimal::add))));
        InBatches.of(invoiceIds, writeOffs::findAllByInvoiceIdIn).stream()
            .filter(org.myweb.flowmat.domain.billing.domain.entity.SalesWriteOff::issued)
            .forEach(one -> off.merge(one.getInvoiceId(), one.getAmount(), BigDecimal::add));
        return off;
    }
}
