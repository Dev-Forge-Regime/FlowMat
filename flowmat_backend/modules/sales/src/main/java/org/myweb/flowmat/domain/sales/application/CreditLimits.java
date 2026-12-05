package org.myweb.flowmat.domain.sales.application;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.sales.api.dto.response.CreditCheckResponse;
import org.myweb.flowmat.domain.sales.application.publicapi.CustomerBalanceSource;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrder;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderLine;
import org.myweb.flowmat.domain.sales.repository.SalesOrderLineRepository;
import org.myweb.flowmat.domain.sales.repository.SalesOrderRepository;
import org.springframework.stereotype.Component;

/**
 * A customer's credit against its limit (docs/architecture/adr/ADR-071-credit-limit.md decision 2): what billing says it owes and
 * will be invoiced for what was shipped, plus what is still to ship on its other confirmed orders, plus this order. Order amounts
 * are valued as an invoice would be (ADR-056 decision 4): each line rounded half up to the won, with 10% tax cut to the won.
 */
@Component
@RequiredArgsConstructor
class CreditLimits {
    /** 한 고객의 확정과 출하가 하나씩 지나가게 잡는 잠금 키의 앞부분(ADR-071 결정 4, ADR-074). */
    static final String KEY = "sales-credit|";
    private static final BigDecimal RATE = new BigDecimal("0.1");

    private final SalesOrderRepository orders;
    private final SalesOrderLineRepository lines;
    private final ShippedQuantities shipped;
    private final PartnerQuery partners;
    private final List<CustomerBalanceSource> balances;

    /** The check for this order with these lines; closed and cancelled orders are not counted, nor is this order twice. */
    CreditCheckResponse check(SalesOrder order, List<SalesOrderLine> orderLines) {
        String project = order.getProjectId();
        String partner = order.getPartnerId();
        BigDecimal limit = partners.creditLimit(project, partner).orElse(null);
        BigDecimal owed = balances.stream().map(source -> source.owed(project, partner)).reduce(BigDecimal.ZERO, BigDecimal::add);
        List<SalesOrder> others = orders.findAllByProjectId(project).stream()
            .filter(other -> partner.equals(other.getPartnerId()) && SalesOrder.CONFIRMED.equals(other.getStatus()))
            .filter(other -> !other.getSalesOrderId().equals(order.getSalesOrderId()))
            .toList();
        BigDecimal open = BigDecimal.ZERO;
        if (!others.isEmpty()) {
            List<String> ids = others.stream().map(SalesOrder::getSalesOrderId).toList();
            Map<String, BigDecimal> sent = shipped.byOrderLine(ids);
            open = withTax(lines.findAllBySalesOrderIdIn(ids).stream()
                .map(line -> supply(line.getQuantity().subtract(sent.getOrDefault(line.getLineId(), BigDecimal.ZERO)), line.getUnitPrice()))
                .reduce(BigDecimal.ZERO, BigDecimal::add));
        }
        BigDecimal mine = withTax(orderLines.stream().map(line -> supply(line.getQuantity(), line.getUnitPrice()))
            .reduce(BigDecimal.ZERO, BigDecimal::add));
        BigDecimal total = owed.add(open).add(mine);
        boolean over = limit != null && total.compareTo(limit) > 0;
        return new CreditCheckResponse(order.getSalesOrderId(), partner, limit, owed, open, mine, total, over);
    }

    /**
     * 확정한 수주의 고객이 지금 어디에 있는지(ADR-074): 받을 돈 + 다른 확정 수주의 남은 양 + 이 수주의 남은 양. 출하는 남은 양을
     * 출하한 것으로 옮길 뿐이라 이 합계를 바꾸지 않는다.
     */
    CreditCheckResponse standing(SalesOrder order) {
        List<SalesOrderLine> mine = lines.findAllBySalesOrderIdOrderByLineNo(order.getSalesOrderId());
        Map<String, BigDecimal> sent = shipped.byOrderLine(List.of(order.getSalesOrderId()));
        return check(order, mine.stream().map(line -> {
            SalesOrderLine left = new SalesOrderLine();
            left.setLineId(line.getLineId());
            left.setUnitPrice(line.getUnitPrice());
            left.setQuantity(line.getQuantity().subtract(sent.getOrDefault(line.getLineId(), BigDecimal.ZERO)));
            return left;
        }).toList());
    }

    /** Whole won as 1,234,000 won, for a message. */
    static String won(BigDecimal amount) {
        return String.format(java.util.Locale.ROOT, "%,d won", amount.setScale(0, RoundingMode.HALF_UP).toBigIntegerExact());
    }

    /** A line's amount left to invoice, rounded half up to the won; nothing when it is all shipped or more. */
    private static BigDecimal supply(BigDecimal quantity, BigDecimal unitPrice) {
        return quantity.signum() <= 0 ? BigDecimal.ZERO : quantity.multiply(unitPrice).setScale(0, RoundingMode.HALF_UP);
    }

    /** The supply with 10% tax cut to the won, as a taxable invoice would charge (ADR-071 decision 2). */
    static BigDecimal withTax(BigDecimal supply) {
        BigDecimal won = supply.setScale(0, RoundingMode.HALF_UP);
        return won.add(won.multiply(RATE).setScale(0, RoundingMode.DOWN));
    }
}
