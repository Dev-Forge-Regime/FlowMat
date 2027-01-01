package org.myweb.flowmat.domain.billing.application;

import jakarta.persistence.criteria.Predicate;
import java.util.ArrayList;
import java.util.List;
import org.myweb.flowmat.global.paging.KeysetCursor;
import org.myweb.flowmat.global.paging.ListPredicates;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;

/** What customer and supplier refunds share when read a page at a time (docs/architecture/adr/ADR-103-list-paging.md). */
final class RefundPages {

    static final Sort NEWEST_FIRST = Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("refundId"));

    private RefundPages() {
    }

    /**
     * @param payment the payment a refund came out of
     * @param text    in the refund's or the payment's number, the partner or the reason, ignoring case
     */
    static <T> Specification<T> matching(String projectId, Class<?> payment, String text, KeysetCursor after) {
        String needle = text == null || text.isBlank() ? null : text.trim();
        return (root, query, cb) -> {
            List<Predicate> where = new ArrayList<>();
            where.add(cb.equal(root.get("projectId"), projectId));
            if (needle != null) {
                where.add(cb.or(ListPredicates.contains(cb, root, needle, "refundNumber", "partnerName", "reason"),
                    ListPredicates.lineContains(cb, query, root, payment, "paymentId", needle, "paymentNumber")));
            }
            if (after != null) {
                where.add(ListPredicates.after(cb, root, "createdAt", "refundId", after));
            }
            return cb.and(where.toArray(Predicate[]::new));
        };
    }
}
