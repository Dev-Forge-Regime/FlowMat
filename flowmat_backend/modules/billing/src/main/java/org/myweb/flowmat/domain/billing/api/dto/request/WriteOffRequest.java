package org.myweb.flowmat.domain.billing.api.dto.request;

import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * 받지 못할 돈을 전표에서 떼어 낸다(docs/architecture/adr/ADR-075-bad-debt.md).
 *
 * @param amount       원 단위, 0보다 크고 그 전표에 남은 받을 돈까지; 비우면 남은 것 전부
 * @param writtenOffOn 전표 발행일 이후
 * @param requestId    the screen's id for this request; sent again, it answers the write-off it already made
 */
public record WriteOffRequest(String invoiceId, LocalDate writtenOffOn, BigDecimal amount, String reason, String requestId) {
}
