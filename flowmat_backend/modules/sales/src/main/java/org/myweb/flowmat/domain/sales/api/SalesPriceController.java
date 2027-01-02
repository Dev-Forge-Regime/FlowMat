package org.myweb.flowmat.domain.sales.api;

import org.myweb.flowmat.domain.sales.api.dto.response.SalesPriceTierResponse;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesPriceTierRequest;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesPriceRequest;
import org.myweb.flowmat.domain.sales.api.dto.response.SalesPriceResponse;
import org.myweb.flowmat.domain.sales.application.SalesPriceService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.myweb.flowmat.global.sheet.SheetResponse;
import org.myweb.flowmat.domain.sales.api.dto.request.PriceChangeRequest;
import org.myweb.flowmat.domain.sales.application.PriceChangeService;
import org.myweb.flowmat.domain.sales.application.SalesPriceSheetService;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesPriceSheetRequest;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Customer price lists (docs/architecture/adr/ADR-072-customer-prices.md). */
@RestController
@RequiredArgsConstructor
@RequestMapping("/sales-prices")
public class SalesPriceController {

    private final SalesPriceService service;
    private final SalesPriceSheetService sheets;
    private final PriceChangeService changes;

    @GetMapping
    public ApiResponse<List<SalesPriceResponse>> list(@RequestParam(value = "projectId", required = false) String projectId,
                                                      @RequestParam(value = "partnerId", required = false) String partnerId) {
        return ApiResponse.ok(service.list(projectId, partnerId));
    }

    @PostMapping
    public ApiResponse<SalesPriceResponse> create(@RequestBody(required = false) SalesPriceRequest request) {
        return ApiResponse.ok(service.create(request));
    }

    @PutMapping("/{priceId}")
    public ApiResponse<SalesPriceResponse> update(@PathVariable("priceId") String priceId,
                                                  @RequestBody(required = false) SalesPriceRequest request) {
        return ApiResponse.ok(service.update(priceId, request));
    }

    @DeleteMapping("/{priceId}")
    public ApiResponse<Void> delete(@PathVariable("priceId") String priceId) {
        service.delete(priceId);
        return ApiResponse.ok(null);
    }

    @GetMapping("/tiers")
    public ApiResponse<List<SalesPriceTierResponse>> tiers(@RequestParam(value = "projectId", required = false) String projectId,
                                                           @RequestParam(value = "partnerId", required = false) String partnerId) {
        return ApiResponse.ok(service.tiers(projectId, partnerId));
    }

    @PostMapping("/tiers")
    public ApiResponse<SalesPriceTierResponse> createTier(@RequestBody(required = false) SalesPriceTierRequest request) {
        return ApiResponse.ok(service.createTier(request));
    }

    @PutMapping("/tiers/{tierId}")
    public ApiResponse<SalesPriceTierResponse> updateTier(@PathVariable("tierId") String tierId,
                                                          @RequestBody(required = false) SalesPriceTierRequest request) {
        return ApiResponse.ok(service.updateTier(tierId, request));
    }

    @DeleteMapping("/tiers/{tierId}")
    public ApiResponse<Void> deleteTier(@PathVariable("tierId") String tierId) {
        service.deleteTier(tierId);
        return ApiResponse.ok(null);
    }

    /** Values from a sheet: what each row would do, or, when it is no dry run, did (docs/architecture/adr/ADR-127-price-sheets.md). */
    @PostMapping("/sheet")
    public ApiResponse<SheetResponse> sheet(@RequestBody(required = false) SalesPriceSheetRequest request) {
        return ApiResponse.ok(sheets.apply(request));
    }

    /** Many prices by percent or amount, from today or a later day; looked at first (docs/architecture/adr/ADR-128-price-changes.md). */
    @PostMapping("/change")
    public ApiResponse<SheetResponse> change(@RequestBody(required = false) PriceChangeRequest request) {
        return ApiResponse.ok(changes.apply(request));
    }
}
