package org.myweb.flowmat.domain.sales.api;

import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.api.dto.response.OrdersToShipResponse;
import org.myweb.flowmat.domain.sales.api.dto.response.SalesOrderPageResponse;
import org.myweb.flowmat.domain.sales.application.SalesOrderSearchService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Reads over a project's sales orders that do not send them all (docs/architecture/adr/ADR-103-list-paging.md). */
@RestController
@RequiredArgsConstructor
@RequestMapping("/sales-orders")
public class SalesOrderSearchController {

    private final SalesOrderSearchService service;

    /** A page of the orders that match, newest first. */
    @GetMapping("/search")
    public ApiResponse<SalesOrderPageResponse> search(@RequestParam(value = "projectId", required = false) String projectId,
                                                      @RequestParam(value = "status", required = false) String status,
                                                      @RequestParam(value = "q", required = false) String text,
                                                      @RequestParam(value = "limit", required = false) Integer limit,
                                                      @RequestParam(value = "cursor", required = false) String cursor) {
        return ApiResponse.ok(service.search(projectId, status, text, limit, cursor));
    }

    /** How many confirmed orders are not shipped in full, and what is left of them. */
    @GetMapping("/to-ship")
    public ApiResponse<OrdersToShipResponse> toShip(@RequestParam(value = "projectId", required = false) String projectId) {
        return ApiResponse.ok(service.toShip(projectId));
    }
}
