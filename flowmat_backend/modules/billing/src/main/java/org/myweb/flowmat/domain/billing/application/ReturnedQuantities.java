package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.repository.TradeStatusRepository;
import org.myweb.flowmat.domain.billing.repository.TradeStatusRepository.CreditedReturn;
import org.myweb.flowmat.domain.billing.repository.TradeStatusRepository.FreeingNote;
import org.myweb.flowmat.domain.billing.repository.TradeStatusRepository.Traded;
import org.myweb.flowmat.domain.purchasing.application.publicapi.CreditView;
import org.myweb.flowmat.domain.purchasing.application.publicapi.PurchaseCreditQuery;
import org.springframework.stereotype.Component;

/**
 * The quantity credit notes take off for goods sent back to the supplier (docs/architecture/adr/ADR-121-trade-status.md decision 3).
 * It goes where the money goes: on the issue date of the credit note given for the return, once however many notes share the
 * return, and only when the note takes money off a line of the same order and item. Purchasing knows how much went back.
 */
@Component
@RequiredArgsConstructor
class ReturnedQuantities {

    private final TradeStatusRepository trades;
    private final PurchaseCreditQuery credits;

    /** One credit note's change of an item's quantity; no money, as its lines have that. */
    record Change(String creditNoteId, String partnerId, String partnerName, String itemId, String itemCode, String itemName,
                  String unitCode, LocalDate lastOn, BigDecimal quantity) implements Traded {
        @Override public String getPartnerId() { return partnerId; }
        @Override public String getPartnerName() { return partnerName; }
        @Override public String getItemId() { return itemId; }
        @Override public String getItemCode() { return itemCode; }
        @Override public String getItemName() { return itemName; }
        @Override public String getUnitCode() { return unitCode; }
        @Override public LocalDate getLastOn() { return lastOn; }
        @Override public BigDecimal getQuantity() { return quantity; }
        @Override public BigDecimal getSupplyAmount() { return BigDecimal.ZERO; }
    }

    /** Of every day; the caller keeps its own. */
    List<Change> changes(String projectId) {
        List<CreditedReturn> noted = trades.creditedReturns(projectId);
        if (noted.isEmpty()) {
            return List.of();
        }
        Map<String, CreditView> returns = credits.find(projectId, noted.stream().map(CreditedReturn::getReturnId).distinct().toList()).stream()
            .collect(Collectors.toMap(CreditView::returnId, Function.identity()));
        // A note that lets the receipts go takes its invoice's whole quantity off already, so a return is never counted on one.
        Map<String, CreditedReturn> first = new HashMap<>();
        noted.stream().filter(one -> !one.getFreesReceipts() && of(returns.get(one.getReturnId()), one))
            .forEach(one -> first.putIfAbsent(one.getReturnId(), one));
        if (first.isEmpty()) {
            return List.of();
        }
        Map<String, FreeingNote> freeing = trades.freeingNotes(projectId).stream()
            .collect(Collectors.toMap(FreeingNote::getInvoiceId, Function.identity(), (one, other) -> one));
        List<Change> changes = new ArrayList<>();
        first.forEach((returnId, note) -> {
            BigDecimal quantity = returns.get(returnId).returnedQuantity();
            changes.add(change(note, note.getCreditNoteId(), note.getLastOn(), quantity.negate()));
            // And what an earlier note of the invoice took off is not the freeing note's to take again.
            FreeingNote all = freeing.get(note.getInvoiceId());
            if (all != null) {
                changes.add(change(note, all.getCreditNoteId(), all.getIssueDate(), quantity));
            }
        });
        return changes;
    }

    private static boolean of(CreditView back, CreditedReturn line) {
        return back != null && back.returnedQuantity() != null && Objects.equals(back.purchaseOrderId(), line.getPurchaseOrderId())
            && Objects.equals(back.itemId(), line.getItemId());
    }

    private static Change change(CreditedReturn line, String creditNoteId, LocalDate on, BigDecimal quantity) {
        return new Change(creditNoteId, line.getPartnerId(), line.getPartnerName(), line.getItemId(), line.getItemCode(), line.getItemName(),
            line.getUnitCode(), on, quantity);
    }
}
