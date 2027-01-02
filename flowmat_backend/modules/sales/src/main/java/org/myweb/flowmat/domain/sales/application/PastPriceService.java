package org.myweb.flowmat.domain.sales.application;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.sales.api.dto.response.PastPriceResponse;
import org.myweb.flowmat.domain.sales.repository.SalesOrderLineRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** The prices a customer's earlier orders were confirmed at (docs/architecture/adr/ADR-118-sales-reorder.md); read only. */
@Service
@RequiredArgsConstructor
public class PastPriceService {
    /** How many of the newest prices an item answers. */
    private static final int PER_ITEM = 3;

    private final SalesOrderLineRepository lines;
    private final PartnerQuery partners;
    private final ProjectAccess access;

    /** Newest first within an item. Whoever reads the project's orders reads their prices, so the same right is asked here. */
    @Transactional(readOnly = true)
    public List<PastPriceResponse> ofCustomer(String projectId, String partnerId) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        String partner = required(partnerId, "partnerId");
        if (partners.find(project, partner).isEmpty()) {
            throw new BusinessException(ErrorCode.NOT_FOUND, "The customer was not found in this project.");
        }
        return lines.findPastPrices(project, partner, PER_ITEM).stream()
            .map(one -> new PastPriceResponse(one.getItemId(), one.getSalesOrderId(), one.getOrderNumber(), one.getOrderDate(),
                one.getQuantity(), one.getUnitCode(), one.getUnitPrice()))
            .toList();
    }

    private static String required(String value, String field) {
        if (value == null || value.isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, field + " is required.");
        }
        return value.trim();
    }
}
