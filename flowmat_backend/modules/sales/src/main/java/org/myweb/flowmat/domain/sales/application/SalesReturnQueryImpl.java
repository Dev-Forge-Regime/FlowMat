package org.myweb.flowmat.domain.sales.application;

import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.application.publicapi.ReturnView;
import org.myweb.flowmat.domain.sales.application.publicapi.SalesReturnQuery;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrder;
import org.myweb.flowmat.domain.sales.domain.entity.SalesReturn;
import org.myweb.flowmat.domain.sales.repository.SalesOrderRepository;
import org.myweb.flowmat.domain.sales.repository.SalesReturnRepository;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class SalesReturnQueryImpl implements SalesReturnQuery {
    private final SalesReturnRepository returns;
    private final SalesOrderRepository orders;

    @Override
    public List<ReturnView> find(String projectId, Collection<String> returnIds) {
        if (returnIds == null || returnIds.isEmpty()) {
            return List.of();
        }
        return views(returns.findAllById(returnIds).stream().filter(one -> projectId.equals(one.getProjectId())).toList());
    }

    @Override
    public List<ReturnView> ofShipments(String projectId, Collection<String> shipmentIds) {
        if (shipmentIds == null || shipmentIds.isEmpty()) {
            return List.of();
        }
        return views(returns.findAllByShipmentIdIn(shipmentIds).stream().filter(one -> projectId.equals(one.getProjectId())).toList());
    }

    private List<ReturnView> views(List<SalesReturn> found) {
        Map<String, SalesOrder> orderOf = orders.findAllById(found.stream().map(SalesReturn::getSalesOrderId).distinct().toList()).stream()
            .collect(Collectors.toMap(SalesOrder::getSalesOrderId, Function.identity()));
        return found.stream().sorted(Comparator.comparing(SalesReturn::getReturnNumber, DocumentNumbers.ORDER))
            .map(one -> new ReturnView(one.getReturnId(), one.getReturnNumber(),
                orderOf.containsKey(one.getSalesOrderId()) ? orderOf.get(one.getSalesOrderId()).getPartnerId() : null,
                one.getShipmentId(), one.getShipmentLineId(), one.getItemId(), one.getQuantity(), one.getReturnedOn(), one.getReason(),
                one.live(), one.replace()))
            .toList();
    }
}
