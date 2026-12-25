package org.myweb.flowmat.domain.production.application;

import jakarta.persistence.criteria.Predicate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.production.api.dto.response.WorkOrderPageResponse;
import org.myweb.flowmat.domain.production.api.dto.response.WorkOrderResponse;
import org.myweb.flowmat.domain.production.api.dto.response.WorkOrderTotalsResponse;
import org.myweb.flowmat.domain.production.domain.entity.ProductionRun;
import org.myweb.flowmat.domain.production.domain.entity.WorkOrder;
import org.myweb.flowmat.domain.production.domain.enums.WorkOrderStatus;
import org.myweb.flowmat.domain.production.repository.ProductionRunRepository;
import org.myweb.flowmat.domain.production.repository.WorkOrderRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.paging.KeysetCursor;
import org.myweb.flowmat.global.paging.ListPredicates;
import org.myweb.flowmat.global.util.InBatches;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** The project's work orders a page at a time, the open ones, and counts of all (docs/architecture/adr/ADR-103-list-paging.md). */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class WorkOrderSearchService {

    private static final String NOT_DELETED = "N";
    private static final List<String> CLOSED = List.of(WorkOrderStatus.COMPLETED.code(), WorkOrderStatus.CANCELLED.code());
    private static final Sort NEWEST_FIRST = Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("workOrderId"));

    private final WorkOrderRepository orders;
    private final ProductionRunRepository runs;
    private final WorkOrderOptionalItems optionalItems;
    private final ProjectAccess access;

    /** @param text in the order number or the title, ignoring case */
    public WorkOrderPageResponse search(String projectId, String status, String text, Integer limit, String cursor) {
        String project = readable(projectId);
        int size = KeysetCursor.limit(limit);
        KeysetCursor after = KeysetCursor.decode(cursor);
        String wanted = status(status);
        String needle = trimToNull(text);
        Specification<WorkOrder> spec = (root, query, cb) -> {
            List<Predicate> where = new ArrayList<>();
            where.add(cb.equal(root.get("projectId"), project));
            where.add(cb.equal(root.get("deletedYn"), NOT_DELETED));
            if (wanted != null) {
                where.add(cb.equal(root.get("workOrderStatus"), wanted));
            }
            if (needle != null) {
                where.add(ListPredicates.contains(cb, root, needle, "workOrderNumber", "workOrderTitle"));
            }
            if (after != null) {
                where.add(ListPredicates.after(cb, root, "createdAt", "workOrderId", after));
            }
            return cb.and(where.toArray(Predicate[]::new));
        };
        KeysetCursor.Page<WorkOrder> page = KeysetCursor.page(orders.findBy(spec, found -> found.sortBy(NEWEST_FIRST).limit(size + 1).all()),
            size, one -> new KeysetCursor(one.getCreatedAt(), one.getWorkOrderId()));
        return new WorkOrderPageResponse(responses(page.rows()), page.nextCursor());
    }

    public List<WorkOrderResponse> open(String projectId) {
        return responses(orders.findAllByProjectIdAndDeletedYnAndWorkOrderStatusNotIn(readable(projectId), NOT_DELETED, CLOSED, NEWEST_FIRST));
    }

    public WorkOrderTotalsResponse totals(String projectId) {
        return orders.countOrders(readable(projectId), CLOSED, WorkOrderStatus.IN_PROGRESS.code(), OffsetDateTime.now());
    }

    private List<WorkOrderResponse> responses(List<WorkOrder> found) {
        List<String> ids = found.stream().map(WorkOrder::getWorkOrderId).toList();
        Map<String, List<ProductionRun>> runsByOrder = InBatches.of(ids, some -> runs.findAllByWorkOrderIdInAndDeletedYn(some, NOT_DELETED))
            .stream().collect(Collectors.groupingBy(ProductionRun::getWorkOrderId));
        Map<String, List<String>> picks = InBatches.of(ids, some -> List.copyOf(optionalItems.of(some).entrySet()))
            .stream().collect(Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue));
        return found.stream().map(order -> WorkOrderServiceImpl.toResponse(order, runsByOrder.getOrDefault(order.getWorkOrderId(), List.of()),
            picks.getOrDefault(order.getWorkOrderId(), List.of()))).toList();
    }

    private static String status(String value) {
        String wanted = trimToNull(value);
        if (wanted == null) {
            return null;
        }
        try {
            return WorkOrderStatus.fromCode(wanted).code();
        } catch (IllegalArgumentException e) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "status must be draft, approved, in_progress, completed or cancelled.");
        }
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
