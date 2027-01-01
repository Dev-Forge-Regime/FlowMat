package org.myweb.flowmat.domain.purchasing.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.purchasing.application.publicapi.LatePurchaseQuery;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrder;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrderLine;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseOrderLineRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseOrderRepository;
import org.myweb.flowmat.global.util.InBatches;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
class LatePurchaseQueryImpl implements LatePurchaseQuery {
    private final PurchaseOrderRepository orders;
    private final PurchaseOrderLineRepository lines;

    @Override
    public List<LatePurchase> late(String projectId, LocalDate day) {
        Map<String, PurchaseOrder> ordered = orders.findAllByProjectIdAndStatus(projectId, PurchaseOrderService.ORDERED).stream()
            .collect(Collectors.toMap(PurchaseOrder::getPurchaseOrderId, Function.identity()));
        Map<String, List<PurchaseOrderLine>> lateLines = InBatches.of(ordered.keySet(), lines::findAllByPurchaseOrderIdInOrderByLineNoAsc)
            .stream()
            .filter(line -> line.remaining().signum() > 0 && isBefore(expected(line, ordered), day))
            .collect(Collectors.groupingBy(PurchaseOrderLine::getPurchaseOrderId));
        List<LatePurchase> found = new ArrayList<>();
        lateLines.forEach((id, late) -> {
            PurchaseOrder order = ordered.get(id);
            List<PurchaseOrderLine> priced = late.stream().filter(line -> line.getUnitPrice() != null).toList();
            found.add(new LatePurchase(id, order.getOrderNumber(), order.getSupplierName(),
                late.stream().map(line -> expected(line, ordered)).min(Comparator.naturalOrder()).orElseThrow(),
                priced.stream().map(line -> line.remaining().multiply(line.getUnitPrice())).reduce(BigDecimal.ZERO, BigDecimal::add),
                late.size() - priced.size()));
        });
        return found;
    }

    private static LocalDate expected(PurchaseOrderLine line, Map<String, PurchaseOrder> ordered) {
        return line.getExpectedDate() != null ? line.getExpectedDate() : ordered.get(line.getPurchaseOrderId()).getExpectedDate();
    }

    private static boolean isBefore(LocalDate expected, LocalDate day) {
        return expected != null && expected.isBefore(day);
    }
}
