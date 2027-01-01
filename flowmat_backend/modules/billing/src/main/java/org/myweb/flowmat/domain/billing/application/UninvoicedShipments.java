package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.domain.entity.InvoicedShipment;
import org.myweb.flowmat.domain.billing.repository.InvoicedShipmentRepository;
import org.myweb.flowmat.domain.sales.application.publicapi.SalesDueQuery;
import org.myweb.flowmat.domain.sales.application.publicapi.SalesShipmentQuery;
import org.myweb.flowmat.domain.sales.application.publicapi.ShipmentView;
import org.myweb.flowmat.global.util.InBatches;
import org.springframework.stereotype.Component;

/** Every shipment of a project an invoice could be issued for, at the supply amount it would have. No access check. */
@Component
@RequiredArgsConstructor
class UninvoicedShipments {
    private final SalesDueQuery sales;
    private final SalesShipmentQuery shipments;
    private final InvoicedShipmentRepository invoiced;

    record Waiting(ShipmentView shipment, BigDecimal supply) {
    }

    List<Waiting> find(String projectId) {
        Set<String> shipped = sales.shippedIds(projectId);
        Set<String> taken = InBatches.of(shipped, invoiced::findAllByShipmentIdIn).stream().map(InvoicedShipment::getShipmentId)
            .collect(Collectors.toSet());
        List<String> left = shipped.stream().filter(id -> !taken.contains(id)).toList();
        return InBatches.of(left, ids -> shipments.find(projectId, ids)).stream()
            .map(one -> new Waiting(one, InvoiceAmounts.supply(
                one.lines().stream().map(line -> InvoiceAmounts.lineSupply(line.quantity(), line.unitPrice())).toList())))
            .toList();
    }
}
