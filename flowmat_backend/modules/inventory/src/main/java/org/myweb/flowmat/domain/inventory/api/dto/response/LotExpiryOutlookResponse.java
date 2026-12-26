package org.myweb.flowmat.domain.inventory.api.dto.response;

import java.time.LocalDate;
import java.util.List;

/**
 * When LOTs that still hold stock run out (docs/domain/lot-expiry.md "만료 전망"), the one to use first at the front.
 *
 * @param expired past their date
 * @param weeks   eight weeks from today, today being the first day of the first
 * @param later   how many run out after those weeks
 */
public record LotExpiryOutlookResponse(List<LotResponse> expired, List<Week> weeks, long later) {

    /** @param to the last day, included */
    public record Week(LocalDate from, LocalDate to, List<LotResponse> lots) {
    }
}
