package org.myweb.flowmat.domain.inventory.api;

import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.inventory.api.dto.response.InventoryPageResponse;
import org.myweb.flowmat.domain.inventory.api.dto.response.InventoryTotalsResponse;
import org.myweb.flowmat.domain.inventory.api.dto.response.LotExpiryOutlookResponse;
import org.myweb.flowmat.domain.inventory.api.dto.response.LotPageResponse;
import org.myweb.flowmat.domain.inventory.application.StockSearchService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Stock records and LOTs a page at a time, and sums over all stock (docs/architecture/adr/ADR-103-list-paging.md). */
@RestController
@RequiredArgsConstructor
public class StockSearchController {

    private final StockSearchService service;

    /** A page of the stock records that match, oldest first. */
    @GetMapping("/inventories/search")
    public ApiResponse<InventoryPageResponse> searchStock(@RequestParam(value = "projectId", required = false) String projectId,
        @RequestParam(value = "itemId", required = false) String itemId,
        @RequestParam(value = "low", defaultValue = "false") boolean low,
        @RequestParam(value = "q", required = false) String text,
        @RequestParam(value = "limit", required = false) Integer limit,
        @RequestParam(value = "cursor", required = false) String cursor) {
        return ApiResponse.ok(service.searchStock(projectId, itemId, low, text, limit, cursor));
    }

    /** How many stock records there are, what they are worth and how many are below their minimum. */
    @GetMapping("/inventories/totals")
    public ApiResponse<InventoryTotalsResponse> stockTotals(@RequestParam(value = "projectId", required = false) String projectId) {
        return ApiResponse.ok(service.stockTotals(projectId));
    }

    /**
     * A page of the LOTs that match, newest first; status may also be open, for every LOT that is not closed, and receipt
     * missing or failed, for LOTs whose receipt checks are.
     */
    @GetMapping("/lots/search")
    public ApiResponse<LotPageResponse> searchLots(@RequestParam(value = "projectId", required = false) String projectId,
        @RequestParam(value = "itemId", required = false) String itemId,
        @RequestParam(value = "status", required = false) String status,
        @RequestParam(value = "expiry", required = false) String expiry,
        @RequestParam(value = "receipt", required = false) String receipt,
        @RequestParam(value = "q", required = false) String text,
        @RequestParam(value = "limit", required = false) Integer limit,
        @RequestParam(value = "cursor", required = false) String cursor) {
        return ApiResponse.ok(service.searchLots(projectId, itemId, status, expiry, receipt, text, limit, cursor));
    }

    /** The LOTs that still hold stock by when they run out: expired, each of the next eight weeks, and how many later. */
    @GetMapping("/lots/expiry-outlook")
    public ApiResponse<LotExpiryOutlookResponse> expiryOutlook(@RequestParam(value = "projectId", required = false) String projectId) {
        return ApiResponse.ok(service.expiryOutlook(projectId));
    }
}
