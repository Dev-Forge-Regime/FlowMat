package org.myweb.flowmat.domain.billing.application;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.domain.entity.BillingPeriodClose;
import org.myweb.flowmat.domain.billing.repository.BillingPeriodCloseRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Component;

/**
 * What every write of a money document asks before writing (ADR-102 decision 3): is its own date in a closed month. Asked
 * under the project's billing lock, which closing also holds, and after a repeated request has been answered.
 */
@Component
@RequiredArgsConstructor
class ClosedMonths {
    private final BillingPeriodCloseRepository closes;

    /** The last closed month; empty when none is closed. */
    Optional<YearMonth> through(String projectId) {
        return closes.findFirstByProjectIdOrderBySeqDesc(projectId)
            .map(BillingPeriodClose::getClosedThrough).map(YearMonth::from);
    }

    static boolean holds(Optional<YearMonth> through, LocalDate date) {
        return through.isPresent() && !YearMonth.from(date).isAfter(through.get());
    }

    static String refusal(YearMonth through) {
        return "Closed through " + through + "; only the project owner can reopen it.";
    }

    void requireOpen(String projectId, LocalDate date) {
        Optional<YearMonth> through = through(projectId);
        if (holds(through, date)) {
            throw new BusinessException(ErrorCode.CONFLICT, refusal(through.get()));
        }
    }
}
