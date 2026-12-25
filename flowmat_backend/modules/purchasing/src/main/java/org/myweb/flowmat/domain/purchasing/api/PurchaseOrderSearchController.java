package org.myweb.flowmat.domain.purchasing.api;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.purchasing.api.dto.response.PurchaseItemPricesResponse;
import org.myweb.flowmat.domain.purchasing.api.dto.response.PurchaseOrderPageResponse;
import org.myweb.flowmat.domain.purchasing.api.dto.response.SupplierPurchaseSummaryResponse;
import org.myweb.flowmat.domain.purchasing.application.PurchaseOrderSearchService;
import org.myweb.flowmat.domain.purchasing.application.SupplierPurchaseService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Reads over a project's purchase orders that do not send them all (docs/architecture/adr/ADR-103-list-paging.md). */
@RestController
@RequiredArgsConstructor
@RequestMapping("/purchase-orders")
public class PurchaseOrderSearchController {

    private final PurchaseOrderSearchService searchService;
    private final SupplierPurchaseService supplierService;

    /** A page of the orders that match, newest first (docs/architecture/adr/ADR-103-list-paging.md). */
    @GetMapping("/search")
    public ApiResponse<PurchaseOrderPageResponse> search(@RequestParam(value = "projectId", required = false) String projectId,
                                                         @RequestParam(value = "status", required = false) String status,
                                                         @RequestParam(value = "q", required = false) String text,
                                                         @RequestParam(value = "lotNo", required = false) String lotNo,
                                                         @RequestParam(value = "itemId", required = false) String itemId,
                                                         @RequestParam(value = "nonconformityId", required = false) String nonconformityId,
                                                         @RequestParam(value = "limit", required = false) Integer limit,
                                                         @RequestParam(value = "cursor", required = false) String cursor) {
        return ApiResponse.ok(searchService.search(projectId, status, text, lotNo, itemId, nonconformityId, limit, cursor));
    }

    /** Delivery, spend and credit due by supplier over every order (docs/domain/purchasing.md PO24, PO41, PO44, PO48). */
    @GetMapping("/supplier-summary")
    public ApiResponse<SupplierPurchaseSummaryResponse> supplierSummary(@RequestParam(value = "projectId", required = false) String projectId,
                                                                        @RequestParam(value = "deliveryDays", required = false) Integer deliveryDays,
                                                                        @RequestParam(value = "spendDays", required = false) Integer spendDays) {
        return ApiResponse.ok(supplierService.summary(projectId, deliveryDays, spendDays));
    }

    /** What each supplier was paid for an item, and when (docs/domain/purchasing.md PO49). */
    @GetMapping("/item-prices")
    public ApiResponse<PurchaseItemPricesResponse> itemPrices(@RequestParam(value = "projectId", required = false) String projectId,
                                                              @RequestParam(value = "itemId", required = false) String itemId) {
        return ApiResponse.ok(supplierService.prices(projectId, itemId));
    }

    /** The suppliers the orders already name (docs/domain/purchasing.md PO10). */
    @GetMapping("/supplier-names")
    public ApiResponse<List<String>> supplierNames(@RequestParam(value = "projectId", required = false) String projectId) {
        return ApiResponse.ok(supplierService.names(projectId));
    }
}
