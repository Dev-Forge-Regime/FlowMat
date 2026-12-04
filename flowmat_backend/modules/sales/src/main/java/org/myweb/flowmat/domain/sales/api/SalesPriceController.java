package org.myweb.flowmat.domain.sales.api;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesPriceRequest;
import org.myweb.flowmat.domain.sales.api.dto.response.SalesPriceResponse;
import org.myweb.flowmat.domain.sales.application.SalesPriceService;
import org.myweb.flowmat.global.response.ApiResponse;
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
}
