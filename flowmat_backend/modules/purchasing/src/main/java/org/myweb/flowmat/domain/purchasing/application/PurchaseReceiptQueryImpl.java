package org.myweb.flowmat.domain.purchasing.application;

import java.math.BigDecimal;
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
            receipts::findAllByPurchaseOrderIdInOrderByReceivedAtAscReceiptIdAsc));
    }

    @Override
    public List<ReceiptRef> refs(String projectId) {
        access.requireProjectReadAccess(projectId);
        Map<String, BigDecimal> returned = new HashMap<>();
        Map<String, String> lineOfReturn = new HashMap<>();
        for (PurchaseReturn one : returns.findAllOfProject(projectId)) {
            returned.merge(one.getLineId(), one.getQuantity(), BigDecimal::add);
            lineOfReturn.put(one.getReturnId(), one.getLineId());
        }
        Set<String> credited = creditedLines(projectId, lineOfReturn);
        return receipts.findRowsByProjectId(projectId).stream()
            .map(one -> new ReceiptRef(one.receiptId(), one.supplierId(), one.supplierName(), one.quantity(), one.unitPrice(),
                one.receivedAt(), one.lineId(), nothingHeld(one, returned.get(one.lineId()), credited.contains(one.lineId()))))
            .toList();
    }

    /** The lines with a supplier credit above 0 as it stands now: the latest change of a credit is its amount (PO52). */
    private Set<String> creditedLines(String projectId, Map<String, String> lineOfReturn) {
        Map<String, BigDecimal> amounts = new HashMap<>();
        credits.findAllOfProject(projectId).forEach(one -> amounts.put(one.getReturnId(), one.getAmount()));
        // Oldest first, so the last one stands; a withdrawal has no amount.
        for (PurchaseCreditChange change : creditChanges.findAllOfProject(projectId)) {
            if (amounts.containsKey(change.getReturnId())) {
                amounts.put(change.getReturnId(), change.getAmount());
            }
        }
        return amounts.entrySet().stream().filter(one -> one.getValue() != null && one.getValue().signum() > 0)
            .map(one -> lineOfReturn.get(one.getKey())).filter(Objects::nonNull).collect(Collectors.toSet());
    }

    private static boolean nothingHeld(ReceiptRow row, BigDecimal returned, boolean credited) {
        if (returned == null || returned.compareTo(row.received()) < 0 || credited) {
            return false;
        }
        // While a replacement is still to come on the line, the supplier will bill what was received; a closed order gets none.
        BigDecimal remaining = row.ordered().add(row.replacement()).subtract(row.received());
        boolean waiting = PurchaseOrderService.ORDERED.equals(row.orderStatus()) && row.replacement().min(remaining).signum() > 0;
        return !waiting;
    }

    @Override
    public List<ReceiptView> find(String projectId, Collection<String> receiptIds) {
        if (receiptIds == null || receiptIds.isEmpty()) {
            return List.of();
        }
        List<PurchaseReceipt> found = InBatches.of(receiptIds, receipts::findAllById);
        List<PurchaseOrder> theirs = InBatches.of(found.stream().map(PurchaseReceipt::getPurchaseOrderId).distinct().toList(),
            orders::findAllById).stream().filter(one -> projectId.equals(one.getProjectId())).toList();
        return views(theirs, found);
    }

    private List<ReceiptView> views(List<PurchaseOrder> theirs, List<PurchaseReceipt> found) {
        if (theirs.isEmpty() || found.isEmpty()) {
            return List.of();
        }
        Map<String, PurchaseOrder> orderOf = theirs.stream().collect(Collectors.toMap(PurchaseOrder::getPurchaseOrderId, Function.identity()));
        List<PurchaseReceipt> kept = found.stream().filter(one -> orderOf.containsKey(one.getPurchaseOrderId())).toList();
        Map<String, PurchaseOrderLine> lineOf = InBatches.of(kept.stream().map(PurchaseReceipt::getLineId).distinct().toList(),
            lines::findAllById).stream()
            .collect(Collectors.toMap(PurchaseOrderLine::getLineId, Function.identity()));
        Map<String, BigDecimal> returned = InBatches.of(orderOf.keySet(), returns::findAllByPurchaseOrderIdIn).stream()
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
                    returned.getOrDefault(line.getLineId(), BigDecimal.ZERO), order.getSupplierId(), line.getReplacementQuantity());
            })
            .toList();
    }
}
