package org.myweb.flowmat.domain.purchasing.application;

import java.time.OffsetDateTime;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogItemView;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogQuery;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.purchasing.application.publicapi.OrderSupplier;
import org.myweb.flowmat.domain.purchasing.application.publicapi.PurchaseReceiptQuery;
import org.myweb.flowmat.domain.purchasing.application.publicapi.ReceiptRef;
import org.myweb.flowmat.domain.purchasing.application.publicapi.ReceiptView;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseCreditChange;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrder;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrderLine;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseReceipt;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseReturn;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseCreditChangeRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseCreditRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseOrderLineRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseOrderRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseReceiptRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseReturnRepository;
import org.myweb.flowmat.domain.purchasing.repository.ReceiptRow;
import org.myweb.flowmat.global.util.InBatches;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class PurchaseReceiptQueryImpl implements PurchaseReceiptQuery {

    private final PurchaseOrderRepository orders;
    private final PurchaseOrderLineRepository lines;
    private final PurchaseReceiptRepository receipts;
    private final PurchaseReturnRepository returns;
    private final CatalogQuery catalog;
    private final ProjectAccess access;
    private final PurchaseCreditRepository credits;
    private final PurchaseCreditChangeRepository creditChanges;

    @Override
    public List<ReceiptView> receivedFrom(String projectId, String supplierId, String supplierName) {
        if (supplierId == null || supplierId.isBlank()) {
            return List.of();
        }
        // Older orders keep a name only; which names are this supplier's is decided as everywhere else, and only theirs are read.
        List<String> names = orders.findNamesWithoutSupplierId(projectId).stream()
            .filter(name -> OrderSupplier.isFrom(null, name, supplierId, supplierName)).toList();
        List<PurchaseOrder> theirs = orders.findOfSupplier(projectId, supplierId);
        if (!names.isEmpty()) {
            theirs = new ArrayList<>(theirs);
            theirs.addAll(InBatches.of(names, batch -> orders.findAllByProjectIdAndSupplierIdIsNullAndSupplierNameIn(projectId, batch)));
        }
        return views(theirs, InBatches.of(theirs.stream().map(PurchaseOrder::getPurchaseOrderId).toList(),
            receipts::findAllByPurchaseOrderIdInOrderByReceivedAtAscReceiptIdAsc), null);
    }

    @Override
    public List<ReceiptRef> refs(String projectId) {
        return standing(projectId, null);
    }

    @Override
    public List<ReceiptRef> refsBefore(String projectId, OffsetDateTime end) {
        return standing(projectId, Objects.requireNonNull(end));
    }

    /** Every receipt with whether its line holds nothing: now when {@code end} is null, else as it was just before it. */
    private List<ReceiptRef> standing(String projectId, OffsetDateTime end) {
        access.requireProjectReadAccess(projectId);
        Map<String, BigDecimal> returned = new HashMap<>();
        Map<String, BigDecimal> replaced = new HashMap<>();
        Map<String, String> lineOfReturn = new HashMap<>();
        for (PurchaseReturn one : returns.findAllOfProject(projectId)) {
            if (!before(one.getReturnedAt(), end)) {
                continue;
            }
            returned.merge(one.getLineId(), one.getQuantity(), BigDecimal::add);
            if ("Y".equals(one.getReplacementYn())) {
                replaced.merge(one.getLineId(), one.getQuantity(), BigDecimal::add);
            }
            lineOfReturn.put(one.getReturnId(), one.getLineId());
        }
        Set<String> credited = creditedLines(projectId, lineOfReturn, end);
        List<ReceiptRow> rows = receipts.findRowsByProjectId(projectId).stream().filter(one -> before(one.receivedAt(), end)).toList();
        Map<String, BigDecimal> received = new HashMap<>();
        rows.forEach(one -> received.merge(one.lineId(), one.quantity(), BigDecimal::add));
        return rows.stream().map(one -> {
            // Now the line says what came and what is to come again; then, the receipts and returns up to then do.
            BigDecimal got = end == null ? one.received() : received.get(one.lineId());
            BigDecimal again = end == null ? one.replacement() : replaced.getOrDefault(one.lineId(), BigDecimal.ZERO);
            // Only an order a person closed stays closed; one that was only full has nothing left to come anyway.
            boolean closed = end == null ? !PurchaseOrderService.ORDERED.equals(one.orderStatus())
                : PurchaseOrderService.CLOSED.equals(one.orderStatus()) && before(one.endedAt(), end);
            return new ReceiptRef(one.receiptId(), one.supplierId(), one.supplierName(), one.quantity(), one.unitPrice(),
                one.receivedAt(), one.lineId(), nothingHeld(one.ordered(), got, again, closed, returned.get(one.lineId()),
                    credited.contains(one.lineId())));
        }).toList();
    }

    private static boolean before(OffsetDateTime at, OffsetDateTime end) {
        return end == null || at != null && at.isBefore(end);
    }

    /** The lines with a supplier credit above 0 as it stood: the latest change of a credit by then is its amount (PO52). */
    private Set<String> creditedLines(String projectId, Map<String, String> lineOfReturn, OffsetDateTime end) {
        Map<String, BigDecimal> amounts = new HashMap<>();
        credits.findAllOfProject(projectId).stream().filter(one -> before(one.getCreditedAt(), end))
            .forEach(one -> amounts.put(one.getReturnId(), one.getAmount()));
        // Oldest first, so the last one stands; a withdrawal has no amount.
        for (PurchaseCreditChange change : creditChanges.findAllOfProject(projectId)) {
            if (before(change.getChangedAt(), end) && amounts.containsKey(change.getReturnId())) {
                amounts.put(change.getReturnId(), change.getAmount());
            }
        }
        return amounts.entrySet().stream().filter(one -> one.getValue() != null && one.getValue().signum() > 0)
            .map(one -> lineOfReturn.get(one.getKey())).filter(Objects::nonNull).collect(Collectors.toSet());
    }

    private static boolean nothingHeld(BigDecimal ordered, BigDecimal received, BigDecimal replacement, boolean closed,
                                       BigDecimal returned, boolean credited) {
        if (returned == null || returned.compareTo(received) < 0 || credited) {
            return false;
        }
        // While a replacement is still to come on the line, the supplier will bill what was received; a closed order gets none.
        BigDecimal remaining = ordered.add(replacement).subtract(received);
        return closed || replacement.min(remaining).signum() <= 0;
    }

    @Override
    public List<ReceiptView> find(String projectId, Collection<String> receiptIds) {
        return views(projectId, receiptIds, null);
    }

    @Override
    public List<ReceiptView> findBefore(String projectId, Collection<String> receiptIds, OffsetDateTime end) {
        access.requireProjectReadAccess(projectId);
        return views(projectId, receiptIds, Objects.requireNonNull(end));
    }

    private List<ReceiptView> views(String projectId, Collection<String> receiptIds, OffsetDateTime end) {
        if (receiptIds == null || receiptIds.isEmpty()) {
            return List.of();
        }
        List<PurchaseReceipt> found = InBatches.of(receiptIds, receipts::findAllById);
        List<PurchaseOrder> theirs = InBatches.of(found.stream().map(PurchaseReceipt::getPurchaseOrderId).distinct().toList(),
            orders::findAllById).stream().filter(one -> projectId.equals(one.getProjectId())).toList();
        return views(theirs, found, end);
    }

    private List<ReceiptView> views(List<PurchaseOrder> theirs, List<PurchaseReceipt> found, OffsetDateTime end) {
        if (theirs.isEmpty() || found.isEmpty()) {
            return List.of();
        }
        Map<String, PurchaseOrder> orderOf = theirs.stream().collect(Collectors.toMap(PurchaseOrder::getPurchaseOrderId, Function.identity()));
        List<PurchaseReceipt> kept = found.stream().filter(one -> orderOf.containsKey(one.getPurchaseOrderId())).toList();
        Map<String, PurchaseOrderLine> lineOf = InBatches.of(kept.stream().map(PurchaseReceipt::getLineId).distinct().toList(),
            lines::findAllById).stream()
            .collect(Collectors.toMap(PurchaseOrderLine::getLineId, Function.identity()));
        Map<String, BigDecimal> returned = InBatches.of(orderOf.keySet(), returns::findAllByPurchaseOrderIdIn).stream()
            .filter(one -> before(one.getReturnedAt(), end))
            .collect(Collectors.groupingBy(PurchaseReturn::getLineId,
                Collectors.reducing(BigDecimal.ZERO, PurchaseReturn::getQuantity, BigDecimal::add)));
        Map<String, BigDecimal> replacedOf = end == null ? Map.of()
            : InBatches.of(orderOf.keySet(), returns::findAllByPurchaseOrderIdIn).stream()
                .filter(one -> before(one.getReturnedAt(), end) && "Y".equals(one.getReplacementYn()))
                .collect(Collectors.groupingBy(PurchaseReturn::getLineId,
                    Collectors.reducing(BigDecimal.ZERO, PurchaseReturn::getQuantity, BigDecimal::add)));
        Map<String, CatalogItemView> items = new HashMap<>();
        List<String> itemIds = lineOf.values().stream().map(PurchaseOrderLine::getItemId).distinct().toList();
        for (int from = 0; from < itemIds.size(); from += InBatches.SIZE) {
            items.putAll(catalog.findItems(itemIds.subList(from, Math.min(from + InBatches.SIZE, itemIds.size()))));
        }
        return kept.stream()
            .filter(one -> lineOf.containsKey(one.getLineId()))
            .sorted(Comparator.comparing(PurchaseReceipt::getReceivedAt).thenComparing(PurchaseReceipt::getReceiptId))
            .map(one -> {
                PurchaseOrder order = orderOf.get(one.getPurchaseOrderId());
                PurchaseOrderLine line = lineOf.get(one.getLineId());
                CatalogItemView item = items.get(line.getItemId());
                return new ReceiptView(one.getReceiptId(), order.getPurchaseOrderId(), order.getOrderNumber(), order.getSupplierName(),
                    line.getLineId(), line.getLineNo() == null ? 0 : line.getLineNo(), line.getItemId(),
                    item == null ? line.getItemId() : item.itemCode(), item == null ? line.getItemId() : item.itemName(),
                    item == null ? null : item.unitCode(), one.getQuantity(), line.getUnitPrice(), one.getLotNo(), one.getReceivedAt(),
                    returned.getOrDefault(line.getLineId(), BigDecimal.ZERO), order.getSupplierId(),
                    // At the line's scale, so that a day's answer reads as today's does.
                    end == null ? line.getReplacementQuantity() : replacedOf.getOrDefault(line.getLineId(), BigDecimal.ZERO)
                        .setScale(line.getReplacementQuantity().scale(), RoundingMode.HALF_UP));
            })
            .toList();
    }
}
