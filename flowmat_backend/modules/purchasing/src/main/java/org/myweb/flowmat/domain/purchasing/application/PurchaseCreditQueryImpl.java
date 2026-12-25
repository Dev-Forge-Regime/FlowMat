package org.myweb.flowmat.domain.purchasing.application;

import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.purchasing.application.publicapi.OrderSupplier;
import org.myweb.flowmat.domain.purchasing.application.publicapi.CreditView;
import org.myweb.flowmat.domain.purchasing.application.publicapi.PurchaseCreditQuery;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseCredit;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseCreditChange;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrder;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrderLine;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseReturn;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseCreditChangeRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseCreditRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseOrderLineRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseOrderRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseReturnRepository;
import org.myweb.flowmat.global.util.InBatches;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class PurchaseCreditQueryImpl implements PurchaseCreditQuery {

    private final PurchaseOrderRepository orders;
    private final PurchaseOrderLineRepository lines;
    private final PurchaseReturnRepository returns;
    private final PurchaseCreditRepository credits;
    private final PurchaseCreditChangeRepository changes;

    @Override
    public List<CreditView> creditsFrom(String projectId, String supplierId, String supplierName) {
        if (supplierId == null || supplierId.isBlank()) {
            return List.of();
        }
        List<PurchaseOrder> theirs = orders.findAllByProjectIdOrderByCreatedAtDescPurchaseOrderIdDesc(projectId).stream()
            .filter(one -> OrderSupplier.isFrom(one.getSupplierId(), one.getSupplierName(), supplierId, supplierName))
            .toList();
        return views(theirs, InBatches.of(theirs.stream().map(PurchaseOrder::getPurchaseOrderId).toList(), credits::findAllByPurchaseOrderIdIn));
    }

    @Override
    public List<CreditView> find(String projectId, Collection<String> returnIds) {
        if (returnIds == null || returnIds.isEmpty()) {
            return List.of();
        }
        List<PurchaseCredit> found = InBatches.of(returnIds, credits::findAllById);
        List<PurchaseOrder> theirs = InBatches.of(found.stream().map(PurchaseCredit::getPurchaseOrderId).distinct().toList(),
            orders::findAllById).stream().filter(one -> projectId.equals(one.getProjectId())).toList();
        return views(theirs, found);
    }

    private List<CreditView> views(List<PurchaseOrder> theirs, List<PurchaseCredit> found) {
        if (theirs.isEmpty() || found.isEmpty()) {
            return List.of();
        }
        Map<String, PurchaseOrder> orderOf = theirs.stream().collect(Collectors.toMap(PurchaseOrder::getPurchaseOrderId, Function.identity()));
        List<PurchaseCredit> kept = found.stream().filter(one -> orderOf.containsKey(one.getPurchaseOrderId())).toList();
        Map<String, PurchaseReturn> returnOf = InBatches.of(kept.stream().map(PurchaseCredit::getReturnId).toList(), returns::findAllById).stream()
            .collect(Collectors.toMap(PurchaseReturn::getReturnId, Function.identity()));
        Map<String, PurchaseOrderLine> lineOf = InBatches.of(returnOf.values().stream().map(PurchaseReturn::getLineId).distinct().toList(), lines::findAllById)
            .stream().collect(Collectors.toMap(PurchaseOrderLine::getLineId, Function.identity()));
        // The latest change of each credit stands (PO52).
        Map<String, PurchaseCreditChange> latest = InBatches.of(orderOf.keySet(), changes::findAllByPurchaseOrderIdIn).stream()
            .collect(Collectors.toMap(PurchaseCreditChange::getReturnId, Function.identity(), (one, other) ->
                Comparator.comparing(PurchaseCreditChange::getChangedAt).thenComparing(PurchaseCreditChange::getChangeId)
                    .compare(one, other) >= 0 ? one : other));
        return kept.stream()
            .sorted(Comparator.comparing(PurchaseCredit::getCreditedAt).thenComparing(PurchaseCredit::getReturnId))
            .map(one -> {
                PurchaseOrder order = orderOf.get(one.getPurchaseOrderId());
                PurchaseReturn back = returnOf.get(one.getReturnId());
                PurchaseOrderLine line = back == null ? null : lineOf.get(back.getLineId());
                PurchaseCreditChange last = latest.get(one.getReturnId());
                return new CreditView(one.getReturnId(), order.getPurchaseOrderId(), order.getOrderNumber(), order.getSupplierName(),
                    line == null ? null : line.getItemId(), back == null ? null : back.getLotNo(), back == null ? null : back.getQuantity(),
                    last == null ? one.getAmount() : last.getAmount(), last == null ? one.getCreditNote() : last.getCreditNote(),
                    one.getCreditedAt(), order.getSupplierId());
            })
            .toList();
    }
}
