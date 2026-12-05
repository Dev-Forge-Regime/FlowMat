package org.myweb.flowmat.domain.billing.api.dto.request;

import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * 입금 가운데 전표에 없는 돈을 고객에게 돌려준다(docs/architecture/adr/ADR-076-customer-refunds.md).
 *
 * @param amount     원 단위, 0보다 크고 그 입금에 남은 돈까지; 비우면 남은 것 전부
 * @param refundedOn 입금일 이후
 * @param method     bank_transfer, cash or other
 * @param requestId  the screen's id for this request; sent again, it answers the refund it already made
 */
public record RefundRequest(String paymentId, LocalDate refundedOn, BigDecimal amount, String method, String reason, String requestId) {
}
