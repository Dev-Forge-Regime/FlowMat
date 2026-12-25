package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.Map;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.domain.entity.CustomerRefund;
import org.myweb.flowmat.domain.billing.repository.CustomerRefundRepository;
import org.myweb.flowmat.global.util.InBatches;
import org.springframework.stereotype.Component;

/**
 * 입금마다 살아 있는 환불의 합(docs/architecture/adr/ADR-076-customer-refunds.md 결정 2). 입금에 남은 돈은 금액 − 배분 − 이것이고,
 * 어디서 세든 이 한 곳에서 읽는다.
 */
@Component
@RequiredArgsConstructor
class PaymentRefunds {
    private final CustomerRefundRepository refunds;

    /** By payment id; payments with none are left out. */
    Map<String, BigDecimal> byPayment(Collection<String> paymentIds) {
        if (paymentIds.isEmpty()) {
            return Map.of();
        }
        return InBatches.of(paymentIds, refunds::findAllByPaymentIdIn).stream().filter(CustomerRefund::issued)
            .collect(Collectors.groupingBy(CustomerRefund::getPaymentId,
                Collectors.reducing(BigDecimal.ZERO, CustomerRefund::getAmount, BigDecimal::add)));
    }
}
