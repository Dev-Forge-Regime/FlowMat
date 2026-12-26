package org.myweb.flowmat.domain.production.application;

import jakarta.persistence.criteria.Predicate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.production.api.dto.response.ProductionRunPageResponse;
import org.myweb.flowmat.domain.production.domain.entity.ProductionRun;
import org.myweb.flowmat.domain.production.domain.entity.WorkOrder;
import org.myweb.flowmat.domain.production.repository.ProductionRunRepository;
import org.myweb.flowmat.domain.production.repository.WorkOrderRepository;
import org.myweb.flowmat.domain.workflow.application.publicapi.WorkflowAccess;
import org.myweb.flowmat.global.paging.KeysetCursor;
import org.myweb.flowmat.global.paging.ListPredicates;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** A workflow's production runs a page at a time, newest first (docs/architecture/adr/ADR-103-list-paging.md). */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class ProductionRunSearchService {

    private static final String NOT_DELETED = "N";
    private static final Sort NEWEST_FIRST = Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("productionRunId"));

    private final ProductionRunRepository runs;
    private final WorkOrderRepository orders;
    private final WorkflowAccess workflowAccess;

    /** @param text in the run number or its work order's number, ignoring case */
    public ProductionRunPageResponse search(String workflowId, String text, Integer limit, String cursor) {
        workflowAccess.requireRead(workflowId);
        int size = KeysetCursor.limit(limit);
        KeysetCursor after = KeysetCursor.decode(cursor);
        String needle = text == null || text.isBlank() ? null : text.trim();
        Specification<ProductionRun> spec = (root, query, cb) -> {
            List<Predicate> where = new ArrayList<>();
            where.add(cb.equal(root.get("workflowId"), workflowId));
            where.add(cb.equal(root.get("deletedYn"), NOT_DELETED));
            if (needle != null) {
                where.add(cb.or(ListPredicates.contains(cb, root, needle, "runNumber"),
                    ListPredicates.lineContains(cb, query, root, WorkOrder.class, "workOrderId", needle, "workOrderNumber")));
            }
            if (after != null) {
                where.add(ListPredicates.after(cb, root, "createdAt", "productionRunId", after));
            }
            return cb.and(where.toArray(Predicate[]::new));
        };
        KeysetCursor.Page<ProductionRun> page = KeysetCursor.page(runs.findBy(spec, found -> found.sortBy(NEWEST_FIRST).limit(size + 1).all()),
            size, one -> new KeysetCursor(one.getCreatedAt(), one.getProductionRunId()));
        Map<String, String> numbers = orders.findAllById(page.rows().stream().map(ProductionRun::getWorkOrderId).filter(Objects::nonNull).distinct().toList())
            .stream().collect(Collectors.toMap(WorkOrder::getWorkOrderId, WorkOrder::getWorkOrderNumber));
        return new ProductionRunPageResponse(page.rows().stream()
            .map(run -> ProductionRunServiceImpl.toResponse(run, run.getWorkOrderId() == null ? null : numbers.get(run.getWorkOrderId()))).toList(),
            page.nextCursor());
    }
}
