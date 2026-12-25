package org.myweb.flowmat.domain.purchasing.application;

import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import jakarta.persistence.criteria.Subquery;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogQuery;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.purchasing.api.dto.response.PurchaseOrderPageResponse;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrder;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrderLine;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseReceipt;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseReturn;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseOrderRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.paging.KeysetCursor;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** The project's purchase orders a page at a time, filtered in the database (docs/architecture/adr/ADR-103-list-paging.md). */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class PurchaseOrderSearchService {

    /** More item ids than this are not sent in one statement; the text says too little then. */
    static final int MAX_ITEMS = 10_000;

    private final PurchaseOrderRepository orders;
    private final PurchaseOrderService service;
    private final CatalogQuery catalog;
    private final ProjectAccess access;

    /**
     * @param text            in the order number, the supplier or a line's item code or name, ignoring case
     * @param lotNo           received as this LOT, ignoring case; with an item, on a line of that item
     * @param itemId          with a line of this item
     * @param nonconformityId with a return that names this NCR
     */
    public PurchaseOrderPageResponse search(String projectId, String status, String text, String lotNo, String itemId,
                                            String nonconformityId, Integer limit, String cursor) {
        String project = trimToNull(projectId);
        if (project == null) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        access.requireProjectReadAccess(project);
        int size = KeysetCursor.limit(limit);
        KeysetCursor after = KeysetCursor.decode(cursor);
        String wantedStatus = trimToNull(status) == null ? null : PurchaseOrderService.status(status);
        String needle = trimToNull(text);
        String lot = trimToNull(lotNo);
        String item = trimToNull(itemId);
        String ncr = trimToNull(nonconformityId);
        Set<String> namedItems = needle == null ? Set.of() : catalog.findItemIdsByText(project, needle);
        if (namedItems.size() > MAX_ITEMS) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "Too many items match; type more of the code or name.");
        }

        Specification<PurchaseOrder> spec = (root, query, cb) -> {
            List<Predicate> where = new ArrayList<>();
            where.add(cb.equal(root.get("projectId"), project));
            if (wantedStatus != null) {
                where.add(cb.equal(root.get("status"), wantedStatus));
            }
            if (needle != null) {
                String pattern = "%" + needle.toLowerCase(Locale.ROOT).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
                List<Predicate> any = new ArrayList<>();
                any.add(cb.like(cb.lower(root.get("orderNumber")), pattern, '\\'));
                any.add(cb.like(cb.lower(root.get("supplierName")), pattern, '\\'));
                if (!namedItems.isEmpty()) {
                    Subquery<Integer> lines = query.subquery(Integer.class);
                    Root<PurchaseOrderLine> line = lines.from(PurchaseOrderLine.class);
                    any.add(cb.exists(lines.select(cb.literal(1)).where(ofOrder(cb, line, root), line.get("itemId").in(namedItems))));
                }
                where.add(cb.or(any.toArray(Predicate[]::new)));
            }
            if (lot != null) {
                Subquery<Integer> received = query.subquery(Integer.class);
                Root<PurchaseReceipt> receipt = received.from(PurchaseReceipt.class);
                List<Predicate> same = new ArrayList<>();
                same.add(ofOrder(cb, receipt, root));
                same.add(cb.equal(cb.lower(cb.trim(receipt.get("lotNo"))), lot.toLowerCase(Locale.ROOT)));
                if (item != null) {
                    Root<PurchaseOrderLine> line = received.from(PurchaseOrderLine.class);
                    same.add(cb.equal(line.get("lineId"), receipt.get("lineId")));
                    same.add(cb.equal(line.get("itemId"), item));
                }
                where.add(cb.exists(received.select(cb.literal(1)).where(same.toArray(Predicate[]::new))));
            } else if (item != null) {
                Subquery<Integer> lines = query.subquery(Integer.class);
                Root<PurchaseOrderLine> line = lines.from(PurchaseOrderLine.class);
                where.add(cb.exists(lines.select(cb.literal(1)).where(ofOrder(cb, line, root), cb.equal(line.get("itemId"), item))));
            }
            if (ncr != null) {
                Subquery<Integer> sentBack = query.subquery(Integer.class);
                Root<PurchaseReturn> back = sentBack.from(PurchaseReturn.class);
                where.add(cb.exists(sentBack.select(cb.literal(1)).where(ofOrder(cb, back, root), cb.equal(back.get("nonconformityId"), ncr))));
            }
            if (after != null) {
                Expression<OffsetDateTime> createdAt = root.get("createdAt");
                where.add(cb.or(cb.lessThan(createdAt, after.at()),
                    cb.and(cb.equal(createdAt, after.at()), cb.lessThan(root.get("purchaseOrderId"), after.id()))));
            }
            return cb.and(where.toArray(Predicate[]::new));
        };
        Sort newestFirst = Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("purchaseOrderId"));
        KeysetCursor.Page<PurchaseOrder> page = KeysetCursor.page(orders.findBy(spec, found -> found.sortBy(newestFirst).limit(size + 1).all()),
            size, one -> new KeysetCursor(one.getCreatedAt(), one.getPurchaseOrderId()));
        return new PurchaseOrderPageResponse(service.responses(page.rows()), page.nextCursor());
    }

    private static Predicate ofOrder(CriteriaBuilder cb, Root<?> part, Root<PurchaseOrder> order) {
        return cb.equal(part.get("purchaseOrderId"), order.get("purchaseOrderId"));
    }

    private static String trimToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
