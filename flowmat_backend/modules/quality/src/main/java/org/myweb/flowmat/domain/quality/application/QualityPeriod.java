package org.myweb.flowmat.domain.quality.application;

import jakarta.persistence.criteria.Predicate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.data.jpa.domain.Specification;

/** Inspections and defects of a project by when they were made. */
final class QualityPeriod {

    private QualityPeriod() {
    }

    /** From {@code from}, which counts, up to {@code to}, which does not; either may be left open. */
    static <T> Specification<T> within(String project, String time, OffsetDateTime from, OffsetDateTime to) {
        requireStorable(from, "from");
        requireStorable(to, "to");
        return (root, query, cb) -> {
            List<Predicate> where = new ArrayList<>();
            where.add(cb.equal(root.get("projectId"), project));
            if (from != null) {
                where.add(cb.greaterThanOrEqualTo(root.<OffsetDateTime>get(time), from));
            }
            if (to != null) {
                where.add(cb.lessThan(root.<OffsetDateTime>get(time), to));
            }
            return cb.and(where.toArray(Predicate[]::new));
        };
    }

    /** The database holds no time of a year far off. */
    private static void requireStorable(OffsetDateTime at, String field) {
        if (at != null && (at.getYear() < 1 || at.getYear() > 9999)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, field + " must use a year between 0001 and 9999.");
        }
    }
}
