package org.myweb.flowmat.domain.production.api;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.production.api.dto.response.WorkOrderPageResponse;
import org.myweb.flowmat.domain.production.api.dto.response.WorkOrderResponse;
import org.myweb.flowmat.domain.production.api.dto.response.WorkOrderTotalsResponse;
import org.myweb.flowmat.domain.production.application.WorkOrderSearchService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Work orders a page at a time, the open ones, and counts of all (docs/architecture/adr/ADR-103-list-paging.md). */
@RestController
@RequiredArgsConstructor
@RequestMapping("/work-orders")
public class WorkOrderSearchController {

    private final WorkOrderSearchService service;

    /** A page of the orders that match, newest first. */
    @GetMapping("/search")
    public ApiResponse<WorkOrderPageResponse> search(@RequestParam(value = "projectId", required = false) String projectId,
                                                     @RequestParam(value = "status", required = false) String status,
                                                     @RequestParam(value = "q", required = false) String text,
                                                     @RequestParam(value = "limit", required = false) Integer limit,
                                                     @RequestParam(value = "cursor", required = false) String cursor) {
        return ApiResponse.ok(service.search(projectId, status, text, limit, cursor));
    }

    /** Every order neither completed nor cancelled, newest first. */
    @GetMapping("/open")
    public ApiResponse<List<WorkOrderResponse>> open(@RequestParam(value = "projectId", required = false) String projectId) {
        return ApiResponse.ok(service.open(projectId));
    }

    /** How many orders there are, and how many of them are open, under way and late. */
    @GetMapping("/totals")
    public ApiResponse<WorkOrderTotalsResponse> totals(@RequestParam(value = "projectId", required = false) String projectId) {
        return ApiResponse.ok(service.totals(projectId));
    }
}
