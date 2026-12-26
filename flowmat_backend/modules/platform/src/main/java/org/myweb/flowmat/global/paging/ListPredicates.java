package org.myweb.flowmat.global.paging;

import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import jakarta.persistence.criteria.Subquery;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.Locale;
import java.util.Map;
import org.myweb.flowmat.global.util.StorableText;

/** The conditions paged lists share (docs/architecture/adr/ADR-103-list-paging.md). */
public final class ListPredicates {

    private ListPredicates() {
    }

    /** Each field is its value; a field without one is not looked at. Refused with a character the database cannot hold. */
    public static Predicate equal(CriteriaBuilder cb, Root<?> root, Map<String, String> wanted) {
        return cb.and(wanted.entrySet().stream().filter(one -> one.getValue() != null).map(one -> {
            StorableText.require(one.getValue(), one.getKey());
            return cb.equal(root.get(one.getKey()), one.getValue());
        }).toArray(Predicate[]::new));
    }

    /** What comes after the cursor in a list read newest first by a time and an id. */
    public static Predicate after(CriteriaBuilder cb, Root<?> root, String time, String id, KeysetCursor cursor) {
        Expression<OffsetDateTime> at = root.get(time);
        // The first condition follows from the second; an index can start from it, and could not from the "or".
        return cb.and(cb.lessThanOrEqualTo(at, cursor.at()),
            cb.or(cb.lessThan(at, cursor.at()), cb.lessThan(root.get(id), cursor.id())));
    }

    /** What comes after the cursor in a list read oldest first by a time and an id. */
    public static Predicate afterOldestFirst(CriteriaBuilder cb, Root<?> root, String time, String id, KeysetCursor cursor) {
        Expression<OffsetDateTime> at = root.get(time);
        return cb.and(cb.greaterThanOrEqualTo(at, cursor.at()),
            cb.or(cb.greaterThan(at, cursor.at()), cb.greaterThan(root.get(id), cursor.id())));
    }

    /** The text in any of the fields, ignoring case; % and _ stand for themselves. Refused with a character the database cannot hold. */
    public static Predicate contains(CriteriaBuilder cb, Root<?> root, String text, String... fields) {
        StorableText.require(text, "q");
        String pattern = "%" + text.toLowerCase(Locale.ROOT).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
        return cb.or(Arrays.stream(fields).map(field -> cb.like(cb.lower(root.get(field)), pattern, '\\')).toArray(Predicate[]::new));
    }

    /** The text in any of the fields of a line of the document, whose id the line keeps in {@code document}. */
    public static Predicate lineContains(CriteriaBuilder cb, CriteriaQuery<?> query, Root<?> root, Class<?> line, String document, String text,
                                         String... fields) {
        Subquery<Integer> lines = query.subquery(Integer.class);
        Root<?> one = lines.from(line);
        return cb.exists(lines.select(cb.literal(1)).where(cb.equal(one.get(document), root.get(document)), contains(cb, one, text, fields)));
    }
}
