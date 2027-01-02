package org.myweb.flowmat.domain.purchasing.application;

import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.purchasing.application.publicapi.OpenPurchaseQuery;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrder;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseOrderLineRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseOrderRepository;
import org.myweb.flowmat.global.util.InBatches;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
class OpenPurchaseQueryImpl implements OpenPurchaseQuery {
    private final PurchaseOrderRepository orders;
    private final PurchaseOrderLineRepository lines;

    @Override
    public List<OpenLine> openLines(String projectId) {
        Map<String, PurchaseOrder> ordered = orders.findAllByProjectIdAndStatus(projectId, PurchaseOrderService.ORDERED).stream()
            .collect(Collectors.toMap(PurchaseOrder::getPurchaseOrderId, Function.identity()));
        return InBatches.of(ordered.keySet(), lines::findAllByPurchaseOrderIdInOrderByLineNoAsc).stream()
            .filter(line -> line.remaining().signum() > 0)
            .map(line -> {
                PurchaseOrder order = ordered.get(line.getPurchaseOrderId());
                return new OpenLine(order.getSupplierId(), order.getSupplierName(),
                    line.getExpectedDate() != null ? line.getExpectedDate() : order.getExpectedDate(),
                    line.getUnitPrice() == null ? null : line.remaining().multiply(line.getUnitPrice()));
            })
            .toList();
    }
}
