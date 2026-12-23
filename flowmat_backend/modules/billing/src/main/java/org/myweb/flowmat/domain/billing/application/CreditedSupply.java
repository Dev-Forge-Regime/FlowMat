package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.domain.entity.SalesCreditNote;
import org.myweb.flowmat.domain.billing.domain.entity.SalesCreditNoteAllowance;
import org.myweb.flowmat.domain.billing.domain.entity.SalesCreditNoteLine;
import org.myweb.flowmat.domain.billing.repository.SalesCreditNoteAllowanceRepository;
import org.myweb.flowmat.domain.billing.repository.SalesCreditNoteLineRepository;
import org.myweb.flowmat.domain.billing.repository.SalesCreditNoteRepository;
import org.springframework.stereotype.Component;

/** What the issued credit notes of one invoice take off each billed shipment line, in supply amounts (ADR-094 decision 3). */
@Component
@RequiredArgsConstructor
class CreditedSupply {
    private final SalesCreditNoteRepository creditNotes;
    private final SalesCreditNoteLineRepository returnLines;
    private final SalesCreditNoteAllowanceRepository allowances;

    record OfLine(BigDecimal returned, BigDecimal allowed) {
        static final OfLine NONE = new OfLine(BigDecimal.ZERO, BigDecimal.ZERO);

        BigDecimal total() {
            return returned.add(allowed);
        }
    }

    /** By shipment line id; lines with nothing credited are left out. */
    Map<String, OfLine> ofInvoice(String invoiceId) {
        List<String> issued = creditNotes.findAllByInvoiceIdIn(List.of(invoiceId)).stream()
            .filter(SalesCreditNote::issued).map(SalesCreditNote::getCreditNoteId).toList();
        if (issued.isEmpty()) {
            return Map.of();
        }
        Map<String, OfLine> found = new HashMap<>();
        returnLines.findAllByCreditNoteIdIn(issued).forEach(one -> found.merge(one.getShipmentLineId(),
            new OfLine(one.getSupplyAmount(), BigDecimal.ZERO), CreditedSupply::add));
        allowances.findAllByCreditNoteIdIn(issued).forEach(one -> found.merge(one.getShipmentLineId(),
            new OfLine(BigDecimal.ZERO, one.getSupplyAmount()), CreditedSupply::add));
        return found;
    }

    /** What issued price reductions take off each of these shipment lines. */
    Map<String, BigDecimal> allowedByShipmentLine(String projectId, Collection<String> shipmentLineIds) {
        List<SalesCreditNoteAllowance> rows = shipmentLineIds.isEmpty() ? List.of() : allowances.findAllByShipmentLineIdIn(shipmentLineIds);
        if (rows.isEmpty()) {
            return Map.of();
        }
        Collection<String> issued = creditNotes.findAllById(rows.stream().map(SalesCreditNoteAllowance::getCreditNoteId).distinct().toList())
            .stream().filter(one -> one.issued() && one.getProjectId().equals(projectId))
            .map(SalesCreditNote::getCreditNoteId).collect(Collectors.toSet());
        return rows.stream().filter(one -> issued.contains(one.getCreditNoteId())).collect(Collectors.groupingBy(
            SalesCreditNoteAllowance::getShipmentLineId,
            Collectors.reducing(BigDecimal.ZERO, SalesCreditNoteAllowance::getSupplyAmount, BigDecimal::add)));
    }

    private static OfLine add(OfLine one, OfLine other) {
        return new OfLine(one.returned().add(other.returned()), one.allowed().add(other.allowed()));
    }
}
