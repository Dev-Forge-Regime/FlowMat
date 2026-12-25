package org.myweb.flowmat.domain.purchasing.application;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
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
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrder;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrderLine;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseReceipt;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseReturn;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseOrderLineRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseOrderRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseReceiptRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseReturnRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class PurchaseReceiptQueryImpl implements PurchaseReceiptQuery {
    static final int BATCH = 1000;

    private final PurchaseOrderRepository orders;
    private final PurchaseOrderLineRepository lines;
    private final PurchaseReceiptRepository receipts;
    private final PurchaseReturnRepository returns;
    private final CatalogQuery catalog;
    private final ProjectAccess access;

    @Override
    public List<ReceiptView> receivedFrom(String projectId, String supplierId, String supplierName) {
        if (supplierId == null || supplierId.isBlank()) {
            return List.of();
        }
        List<PurchaseOrder> theirs = orders.findAllByProjectIdOrderByCreatedAtDescPurchaseOrderIdDesc(projectId).stream()
            .filter(one -> OrderSupplier.isFrom(one.getSupplierId(), one.getSupplierName(), supplierId, supplierName))
            .toList();
        return views(theirs, receipts.findAllByPurchaseOrderIdInOrderByReceivedAtAscReceiptIdAsc(
            theirs.stream().map(PurchaseOrder::getPurchaseOrderId).toList()));
    }

    @Override
    public List<ReceiptRef> refs(String projectId) {
        access.requireProjectReadAccess(projectId);
        return receipts.findRefsByProjectId(projectId);
    }

    @Override
    public List<ReceiptView> find(String projectId, Collection<String> receiptIds) {
        if (receiptIds == null || receiptIds.isEmpty()) {
            return List.of();
        }
        List<PurchaseReceipt> found = inBatches(receiptIds, receipts::findAllById);
        List<PurchaseOrder> theirs = inBatches(found.stream().map(PurchaseReceipt::getPurchaseOrderId).distinct().toList(),
            orders::findAllById).stream().filter(one -> projectId.equals(one.getProjectId())).toList();
        return views(theirs, found);
    }

    private List<ReceiptView> views(List<PurchaseOrder> theirs, List<PurchaseReceipt> found) {
        if (theirs.isEmpty() || found.isEmpty()) {
            return List.of();
        }
        Map<String, PurchaseOrder> orderOf = theirs.stream().collect(Collectors.toMap(PurchaseOrder::getPurchaseOrderId, Function.identity()));
        List<PurchaseReceipt> kept = found.stream().filter(one -> orderOf.containsKey(one.getPurchaseOrderId())).toList();
        Map<String, PurchaseOrderLine> lineOf = inBatches(kept.stream().map(PurchaseReceipt::getLineId).distinct().toList(),
            lines::findAllById).stream()
            .collect(Collectors.toMap(PurchaseOrderLine::getLineId, Function.identity()));
        Map<String, BigDecimal> returned = inBatches(orderOf.keySet(), returns::findAllByPurchaseOrderIdIn).stream()
            .collect(Collectors.groupingBy(PurchaseReturn::getLineId,
                Collectors.reducing(BigDecimal.ZERO, PurchaseReturn::getQuantity, BigDecimal::add)));
        Map<String, CatalogItemView> items = new HashMap<>();
        List<String> itemIds = lineOf.values().stream().map(PurchaseOrderLine::getItemId).distinct().toList();
        for (int from = 0; from < itemIds.size(); from += BATCH) {
            items.putAll(catalog.findItems(itemIds.subList(from, Math.min(from + BATCH, itemIds.size()))));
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
                    returned.getOrDefault(line.getLineId(), BigDecimal.ZERO), order.getSupplierId());
            })
            .toList();
    }

    /** Asks for ids a batch at a time: PostgreSQL takes no more than 65,535 parameters in one statement. */
    private static <T> List<T> inBatches(Collection<String> ids, Function<List<String>, ? extends Iterable<T>> read) {
        List<String> all = List.copyOf(ids);
        List<T> found = new ArrayList<>();
        for (int from = 0; from < all.size(); from += BATCH) {
            read.apply(all.subList(from, Math.min(from + BATCH, all.size()))).forEach(found::add);
        }
        return found;
    }
}
