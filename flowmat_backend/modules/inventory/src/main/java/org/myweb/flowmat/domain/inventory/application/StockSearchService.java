package org.myweb.flowmat.domain.inventory.application;

import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogItemView;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogQuery;
import org.myweb.flowmat.domain.inventory.api.dto.response.InventoryPageResponse;
import org.myweb.flowmat.domain.inventory.api.dto.response.InventoryResponse;
import org.myweb.flowmat.domain.inventory.api.dto.response.InventoryTotalsResponse;
import org.myweb.flowmat.domain.inventory.api.dto.response.LotPageResponse;
import org.myweb.flowmat.domain.inventory.api.dto.response.LotResponse;
import org.myweb.flowmat.domain.inventory.domain.entity.Inventory;
import org.myweb.flowmat.domain.inventory.domain.entity.LotMaster;
import org.myweb.flowmat.domain.inventory.domain.enums.LotStatus;
import org.myweb.flowmat.domain.inventory.repository.InventoryRepository;
import org.myweb.flowmat.domain.inventory.repository.InventoryRepository.ItemStock;
import org.myweb.flowmat.domain.inventory.repository.LotMasterRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.paging.KeysetCursor;
import org.myweb.flowmat.global.paging.ListPredicates;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Stock records and LOTs a page at a time, and sums over all stock (docs/architecture/adr/ADR-103-list-paging.md). */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class StockSearchService {

    /** More item ids than this are not sent in one statement; the text says too little then. */
    private static final int MAX_ITEMS = 10_000;
    /** How far ahead {@code expiry=soon} looks (docs/domain/lot-expiry.md). */
    private static final int SOON_DAYS = 30;
    private static final String NOT_DELETED = "N";
    /** Stock records and LOTs keep the order their whole lists have always had. */
    private static final Sort OLDEST_FIRST = Sort.by(Sort.Order.asc("createdAt"), Sort.Order.asc("inventoryId"));
    private static final Sort NEWEST_FIRST = Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("lotId"));

    private final InventoryRepository inventories;
    private final LotMasterRepository lots;
    private final CatalogQuery catalog;
    private final ProjectCalendarQuery calendar;
    private final ProjectAccess access;

    /**
     * @param low  only records whose available stock is below their minimum
     * @param text in the place, the LOT number, or the item's code or name, ignoring case
     */
    public InventoryPageResponse searchStock(String projectId, String itemId, boolean low, String text, Integer limit, String cursor) {
        String project = readable(projectId);
        int size = KeysetCursor.limit(limit);
        KeysetCursor after = KeysetCursor.decode(cursor);
        String item = trimToNull(itemId);
        StorableText.require(item, "itemId");
        String needle = trimToNull(text);
        Set<String> namedItems = namedItems(project, needle);
        Specification<Inventory> spec = (root, query, cb) -> {
            List<Predicate> where = new ArrayList<>();
            where.add(cb.equal(root.get("projectId"), project));
            where.add(cb.equal(root.get("deletedYn"), NOT_DELETED));
            if (item != null) {
                where.add(cb.equal(root.get("itemId"), item));
            }
            if (low) {
                // As InventoryServiceImpl.stockLevel says it.
                where.add(cb.greaterThan(root.<BigDecimal>get("minThreshold"), BigDecimal.ZERO));
                where.add(cb.lessThan(cb.coalesce(root.<BigDecimal>get("availableQuantity"), BigDecimal.ZERO), root.<BigDecimal>get("minThreshold")));
            }
            if (needle != null) {
                where.add(any(cb, root, namedItems, ListPredicates.contains(cb, root, needle, "location"), ofLot(cb, query, root, needle)));
            }
            if (after != null) {
                where.add(ListPredicates.afterOldestFirst(cb, root, "createdAt", "inventoryId", after));
            }
            return cb.and(where.toArray(Predicate[]::new));
        };
        KeysetCursor.Page<Inventory> page = KeysetCursor.page(
            inventories.findBy(spec, found -> found.sortBy(OLDEST_FIRST).limit(size + 1).all()),
            size, one -> new KeysetCursor(one.getCreatedAt(), one.getInventoryId()));
        Map<String, String> lotNos = lots.findAllById(page.rows().stream().map(Inventory::getLotId).filter(Objects::nonNull).distinct().toList())
            .stream().collect(Collectors.toMap(LotMaster::getLotId, LotMaster::getLotNo));
        List<InventoryResponse> rows = page.rows().stream()
            .map(row -> InventoryServiceImpl.toResponse(row, row.getLotId() == null ? null : lotNos.get(row.getLotId()))).toList();
        return new InventoryPageResponse(rows, page.nextCursor());
    }

    public InventoryTotalsResponse stockTotals(String projectId) {
        String project = readable(projectId);
        Map<String, BigDecimal> costs = catalog.findProjectItems(project).stream().filter(item -> item.unitCost() != null && item.unitCost().signum() > 0)
            .collect(Collectors.toMap(CatalogItemView::itemId, CatalogItemView::unitCost));
        long records = 0;
        long uncosted = 0;
        long low = 0;
        BigDecimal value = BigDecimal.ZERO;
        for (ItemStock stock : inventories.stockByItem(project)) {
            records += stock.getStockRows();
            low += stock.getLowRows();
            BigDecimal cost = costs.get(stock.getItemId());
            if (cost == null) {
                uncosted += stock.getHeldRows();
            } else {
                value = value.add(stock.getQuantity().multiply(cost));
            }
        }
        return new InventoryTotalsResponse(records, value.setScale(4, RoundingMode.HALF_UP), uncosted, low);
    }

    /**
     * @param status a LOT status, or {@code open} for every LOT that is not closed
     * @param expiry {@code expired}, {@code soon} (within 30 days from today, not yet expired) or {@code none} (no expiry date)
     * @param text   in the LOT number, or the item's code or name, ignoring case
     */
    public LotPageResponse searchLots(String projectId, String itemId, String status, String expiry, String text, Integer limit, String cursor) {
        String project = readable(projectId);
        int size = KeysetCursor.limit(limit);
        KeysetCursor after = KeysetCursor.decode(cursor);
        String item = trimToNull(itemId);
        StorableText.require(item, "itemId");
        String wanted = oneOf(status, "status", lotStatuses());
        String until = oneOf(expiry, "expiry", List.of("expired", "soon", "none"));
        String needle = trimToNull(text);
        Set<String> namedItems = namedItems(project, needle);
        LocalDate today = calendar.today(project);
        Specification<LotMaster> spec = (root, query, cb) -> {
            List<Predicate> where = new ArrayList<>();
            where.add(cb.equal(root.get("projectId"), project));
            if (item != null) {
                where.add(cb.equal(root.get("itemId"), item));
            }
            if ("open".equals(wanted)) {
                where.add(cb.or(cb.isNull(root.get("lotStatus")), cb.notEqual(root.get("lotStatus"), LotStatus.CLOSED.code())));
            } else if (wanted != null) {
                where.add(cb.equal(root.get("lotStatus"), wanted));
            }
            if ("expired".equals(until)) {
                where.add(cb.lessThan(root.<LocalDate>get("expiryDate"), today));
            } else if ("soon".equals(until)) {
                where.add(cb.between(root.<LocalDate>get("expiryDate"), today, today.plusDays(SOON_DAYS)));
            } else if (until != null) {
                where.add(cb.isNull(root.get("expiryDate")));
            }
            if (needle != null) {
                where.add(any(cb, root, namedItems, ListPredicates.contains(cb, root, needle, "lotNo")));
            }
            if (after != null) {
                where.add(ListPredicates.after(cb, root, "createdAt", "lotId", after));
            }
            return cb.and(where.toArray(Predicate[]::new));
        };
        KeysetCursor.Page<LotMaster> page = KeysetCursor.page(
            lots.findBy(spec, found -> found.sortBy(NEWEST_FIRST).limit(size + 1).all()),
            size, one -> new KeysetCursor(one.getCreatedAt(), one.getLotId()));
        List<String> ids = page.rows().stream().map(LotMaster::getLotId).toList();
        Map<String, List<Inventory>> stockByLot = ids.isEmpty() ? Map.of() : inventories.findAllByLotIdInAndDeletedYn(ids, NOT_DELETED).stream()
            .collect(Collectors.groupingBy(Inventory::getLotId));
        List<LotResponse> rows = page.rows().stream().map(lot -> LotServiceImpl.toResponse(lot, stockByLot.getOrDefault(lot.getLotId(), List.of()), today))
            .toList();
        return new LotPageResponse(rows, page.nextCursor());
    }

    private Set<String> namedItems(String project, String needle) {
        if (needle == null) {
            return Set.of();
        }
        StorableText.require(needle, "q");
        Set<String> found = catalog.findItemIdsByText(project, needle);
        if (found.size() > MAX_ITEMS) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "Too many items match; type more of the code or name.");
        }
        return found;
    }

    private static Predicate any(CriteriaBuilder cb, Root<?> root, Set<String> items, Predicate... texts) {
        List<Predicate> any = new ArrayList<>(List.of(texts));
        if (!items.isEmpty()) {
            any.add(root.get("itemId").in(items));
        }
        return cb.or(any.toArray(Predicate[]::new));
    }

    private static Predicate ofLot(CriteriaBuilder cb, CriteriaQuery<?> query, Root<Inventory> root, String needle) {
        return ListPredicates.lineContains(cb, query, root, LotMaster.class, "lotId", needle, "lotNo");
    }

    private static List<String> lotStatuses() {
        List<String> all = new ArrayList<>(List.of("open"));
        Arrays.stream(LotStatus.values()).map(LotStatus::code).forEach(all::add);
        return all;
    }

    private static String oneOf(String typed, String field, List<String> known) {
        String value = trimToNull(typed);
        if (value != null && !known.contains(value)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, field + " is one of " + String.join(", ", known) + ".");
        }
        return value;
    }

    private String readable(String projectId) {
        String project = trimToNull(projectId);
        if (project == null) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        access.requireProjectReadAccess(project);
        return project;
    }

    private static String trimToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
