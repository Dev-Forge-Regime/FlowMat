package org.myweb.flowmat.domain.sales.application;

import jakarta.persistence.criteria.Predicate;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.sales.api.dto.response.OrdersToShipResponse;
import org.myweb.flowmat.domain.sales.api.dto.response.SalesOrderPageResponse;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrder;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderLine;
import org.myweb.flowmat.domain.sales.repository.SalesOrderLineRepository;
import org.myweb.flowmat.domain.sales.repository.SalesOrderLineRepository.ConfirmedLine;
import org.myweb.flowmat.domain.sales.repository.SalesOrderRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.paging.KeysetCursor;
import org.myweb.flowmat.global.paging.ListPredicates;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** The project's sales orders a page at a time, and sums over all of them (docs/architecture/adr/ADR-103-list-paging.md). */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class SalesOrderSearchService {

    private final SalesOrderRepository orders;
    private final SalesOrderLineRepository lines;
    private final SalesOrderService service;
    private final ProjectAccess access;

    /** @param text in the order number, the customer, their reference or a line's item code or name, ignoring case */
    public SalesOrderPageResponse search(String projectId, String status, String text, Integer limit, String cursor) {
        String project = readable(projectId);
        int size = KeysetCursor.limit(limit);
        KeysetCursor after = KeysetCursor.decode(cursor);
        String wanted = trimToNull(status) == null ? null : SalesOrderService.status(status);
        String needle = trimToNull(text);
        Specification<SalesOrder> spec = (root, query, cb) -> {
            List<Predicate> where = new ArrayList<>();
            where.add(cb.equal(root.get("projectId"), project));
            if (wanted != null) {
                where.add(cb.equal(root.get("status"), wanted));
            }
            if (needle != null) {
                where.add(cb.or(ListPredicates.contains(cb, root, needle, "orderNumber", "partnerName", "customerReference"),
                    ListPredicates.lineContains(cb, query, root, SalesOrderLine.class, "salesOrderId", needle, "itemCode", "itemName",
                        "customerItemCode")));
            }
            if (after != null) {
                where.add(ListPredicates.after(cb, root, "createdAt", "salesOrderId", after));
            }
            return cb.and(where.toArray(Predicate[]::new));
        };
        Sort newestFirst = Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("salesOrderId"));
        KeysetCursor.Page<SalesOrder> page = KeysetCursor.page(orders.findBy(spec, found -> found.sortBy(newestFirst).limit(size + 1).all()),
            size, one -> new KeysetCursor(one.getCreatedAt(), one.getSalesOrderId()));
        return new SalesOrderPageResponse(service.responses(project, page.rows()), page.nextCursor());
    }

    /** Confirmed orders with a line not shipped in full, less what came back to be sent again, and what is left at the order prices. */
    public OrdersToShipResponse toShip(String projectId) {
        Map<String, BigDecimal> left = leftToShip(lines.findConfirmedLines(readable(projectId)));
        return new OrdersToShipResponse(left.size(), left.values().stream().reduce(BigDecimal.ZERO, BigDecimal::add).setScale(4, RoundingMode.HALF_UP));
    }

    /** What is left to ship at the order prices, by order; an order with nothing left is not in it. */
    static Map<String, BigDecimal> leftToShip(List<ConfirmedLine> confirmed) {
        return confirmed.stream().filter(line -> remaining(line).signum() > 0)
            .collect(Collectors.groupingBy(ConfirmedLine::getSalesOrderId, Collectors.reducing(BigDecimal.ZERO,
                line -> remaining(line).multiply(line.getUnitPrice()), BigDecimal::add)));
    }

    private static BigDecimal remaining(ConfirmedLine line) {
        return line.getQuantity().subtract(line.getSent()).add(line.getReplaced());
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
