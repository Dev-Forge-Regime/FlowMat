package org.myweb.flowmat.domain.inventory.application;

import jakarta.persistence.criteria.Predicate;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogQuery;
import org.myweb.flowmat.domain.inventory.api.dto.response.WarehouseTaskPageResponse;
import org.myweb.flowmat.domain.inventory.domain.entity.LotMaster;
import org.myweb.flowmat.domain.inventory.domain.entity.WarehouseTask;
import org.myweb.flowmat.domain.inventory.repository.WarehouseTaskRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.paging.KeysetCursor;
import org.myweb.flowmat.global.paging.ListPredicates;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Warehouse tasks a page at a time, newest first (docs/architecture/adr/ADR-103-list-paging.md). */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class WarehouseTaskSearchService {

    private static final List<String> STATUSES = List.of("open", "done", "cancelled");
    /** More item ids than this are not sent in one statement; the text says too little then. */
    private static final int MAX_ITEMS = 10_000;
    private static final Sort NEWEST_FIRST = Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("taskId"));

    private final WarehouseTaskRepository tasks;
    private final WarehouseTaskService taskService;
    private final CatalogQuery catalog;
    private final ProjectAccess access;

    /**
     * @param assignedTo only tasks given to this user
     * @param unassigned only tasks given to no one
     * @param text       in the task number, either place, the LOT number, or the item's code or name, ignoring case
     */
    public WarehouseTaskPageResponse search(String projectId, String status, String assignedTo, boolean unassigned, String text, Integer limit,
        String cursor) {
        String project = trimToNull(projectId);
        if (project == null) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        access.requireProjectReadAccess(project);
        int size = KeysetCursor.limit(limit);
        KeysetCursor after = KeysetCursor.decode(cursor);
        String wanted = trimToNull(status);
        if (wanted != null && !STATUSES.contains(wanted)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "status is one of " + String.join(", ", STATUSES) + ".");
        }
        String assignee = trimToNull(assignedTo);
        StorableText.require(assignee, "assignedTo");
        String needle = trimToNull(text);
        StorableText.require(needle, "q");
        Set<String> items = needle == null ? Set.of() : catalog.findItemIdsByText(project, needle);
        if (items.size() > MAX_ITEMS) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "Too many items match; type more of the code or name.");
        }
        Specification<WarehouseTask> spec = (root, query, cb) -> {
            List<Predicate> where = new ArrayList<>();
            where.add(cb.equal(root.get("projectId"), project));
            if (wanted != null) {
                where.add(cb.equal(root.get("status"), wanted));
            }
            if (assignee != null) {
                where.add(cb.equal(root.get("assignedTo"), assignee));
            }
            if (unassigned) {
                where.add(cb.isNull(root.get("assignedTo")));
            }
            if (needle != null) {
                List<Predicate> any = new ArrayList<>();
                any.add(ListPredicates.contains(cb, root, needle, "taskNo", "fromLocation", "toLocation"));
                any.add(ListPredicates.lineContains(cb, query, root, LotMaster.class, "lotId", needle, "lotNo"));
                if (!items.isEmpty()) {
                    any.add(root.get("itemId").in(items));
                }
                where.add(cb.or(any.toArray(Predicate[]::new)));
            }
            if (after != null) {
                where.add(ListPredicates.after(cb, root, "createdAt", "taskId", after));
            }
            return cb.and(where.toArray(Predicate[]::new));
        };
        KeysetCursor.Page<WarehouseTask> page = KeysetCursor.page(tasks.findBy(spec, found -> found.sortBy(NEWEST_FIRST).limit(size + 1).all()),
            size, one -> new KeysetCursor(one.getCreatedAt(), one.getTaskId()));
        return new WarehouseTaskPageResponse(taskService.responses(page.rows()), page.nextCursor());
    }

    private static String trimToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
