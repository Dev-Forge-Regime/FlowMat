package org.myweb.flowmat.domain.purchasing.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.purchasing.api.dto.request.PurchaseOrderRequest;
import org.myweb.flowmat.domain.purchasing.application.publicapi.PurchaseDraftCommand;
import org.myweb.flowmat.domain.purchasing.application.publicapi.PurchasesForOrders;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrder;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrderLine;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseOrderLineRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseOrderRepository;
import org.myweb.flowmat.domain.purchasing.repository.SupplierItemRepository;
import org.myweb.flowmat.global.util.InBatches;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
class PurchasesForOrdersImpl implements PurchasesForOrders {
    private static final List<String> OPEN = List.of(PurchaseOrderService.ORDERED, PurchaseOrderService.DRAFT);

    private final PurchaseOrderRepository orders;
    private final PurchaseOrderLineRepository lines;
    private final SupplierItemRepository supplierItems;
    private final SupplierDirectory directory;
    private final PurchaseOrderService service;

    @Override
    @Transactional(readOnly = true)
    public Map<String, Supply> supply(String projectId, LocalDate today) {
        Map<String, PurchaseOrder> open = OPEN.stream()
            .flatMap(status -> orders.findAllByProjectIdAndStatus(projectId, status).stream())
            .collect(Collectors.toMap(PurchaseOrder::getPurchaseOrderId, Function.identity()));
        Map<String, Supply> byItem = new HashMap<>();
        for (PurchaseOrderLine line : InBatches.of(open.keySet(), lines::findAllByPurchaseOrderIdInOrderByLineNoAsc)) {
            BigDecimal left = line.remaining();
            if (left.signum() <= 0) {
                continue;
            }
            PurchaseOrder order = open.get(line.getPurchaseOrderId());
            boolean ordered = PurchaseOrderService.ORDERED.equals(order.getStatus());
            LocalDate day = expected(order, line);
            byItem.merge(line.getItemId(), new Supply(ordered ? left : BigDecimal.ZERO, ordered ? BigDecimal.ZERO : left,
                    ordered && (day == null || day.isBefore(today)) ? left : BigDecimal.ZERO),
                (one, other) -> new Supply(one.ordered().add(other.ordered()), one.drafted().add(other.drafted()),
                    one.undated().add(other.undated())));
        }
        return byItem;
    }

    @Override
    @Transactional(readOnly = true)
    public Map<String, UsualSupplier> usualSuppliers(String projectId, Collection<String> itemIds) {
        Map<String, SupplierDirectory.Entry> suppliers = directory.all(projectId).stream().filter(SupplierDirectory.Entry::active)
            .collect(Collectors.toMap(SupplierDirectory.Entry::id, Function.identity()));
        Set<String> wanted = new HashSet<>(itemIds);
        Map<String, UsualSupplier> found = new HashMap<>();
        supplierItems.findAllByProjectId(projectId).stream()
            .filter(one -> wanted.contains(one.getItemId()) && suppliers.containsKey(one.getSupplierId()))
            .forEach(one -> found.put(one.getItemId(),
                new UsualSupplier(one.getSupplierId(), suppliers.get(one.getSupplierId()).name(), one.getUnitPrice())));
        return found;
    }

    @Override
    @Transactional(readOnly = true)
    public List<Purchase> find(String projectId, Collection<String> purchaseOrderIds) {
        List<PurchaseOrder> found = InBatches.of(purchaseOrderIds, orders::findAllById).stream()
            .filter(order -> order.getProjectId().equals(projectId)).toList();
        Map<String, List<PurchaseOrderLine>> byOrder = InBatches.of(found.stream().map(PurchaseOrder::getPurchaseOrderId).toList(),
            lines::findAllByPurchaseOrderIdInOrderByLineNoAsc).stream().collect(Collectors.groupingBy(PurchaseOrderLine::getPurchaseOrderId));
        return found.stream().map(order -> new Purchase(order.getPurchaseOrderId(), order.getOrderNumber(), order.getSupplierName(),
            order.getStatus(), byOrder.getOrDefault(order.getPurchaseOrderId(), List.of()).stream()
                .map(line -> new Purchase.Line(line.getItemId(), line.getQuantity(), line.getReceivedQuantity(),
                    OPEN.contains(order.getStatus()) ? line.remaining().max(BigDecimal.ZERO) : BigDecimal.ZERO, expected(order, line)))
                .toList())).toList();
    }

    @Override
    @Transactional
    public String draft(String projectId, String supplierId, String note, List<PurchaseDraftCommand.Line> wanted) {
        Map<String, UsualSupplier> usual = usualSuppliers(projectId, wanted.stream().map(PurchaseDraftCommand.Line::itemId).toList());
        return service.create(new PurchaseOrderRequest(projectId, null, null, note, wanted.stream().map(line -> {
            UsualSupplier one = usual.get(line.itemId());
            return new PurchaseOrderRequest.Line(line.itemId(), line.quantity(), null, null,
                one != null && one.supplierId().equals(supplierId) ? one.unitPrice() : null);
        }).toList(), null, supplierId)).purchaseOrderId();
    }

    private static LocalDate expected(PurchaseOrder order, PurchaseOrderLine line) {
        return line.getExpectedDate() != null ? line.getExpectedDate() : order.getExpectedDate();
    }
}
