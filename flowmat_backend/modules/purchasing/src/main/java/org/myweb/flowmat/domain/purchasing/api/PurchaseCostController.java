package org.myweb.flowmat.domain.purchasing.api;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.purchasing.api.dto.request.PurchaseCostRequest;
import org.myweb.flowmat.domain.purchasing.api.dto.request.PurchaseOrderEndRequest;
import org.myweb.flowmat.domain.purchasing.api.dto.response.PurchaseCostResponse;
import org.myweb.flowmat.domain.purchasing.application.PurchaseCostService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Freight, duty and other costs of bought goods (docs/architecture/adr/ADR-117-purchase-extra-costs.md). */
@RestController
@RequiredArgsConstructor
@RequestMapping("/purchase-costs")
public class PurchaseCostController {

    private final PurchaseCostService service;

    @GetMapping
    public ApiResponse<List<PurchaseCostResponse>> list(@RequestParam(value = "purchaseOrderId", required = false) String purchaseOrderId) {
        return ApiResponse.ok(service.list(purchaseOrderId));
    }

    @PostMapping
    public ApiResponse<PurchaseCostResponse> record(@RequestBody(required = false) PurchaseCostRequest request) {
        return ApiResponse.ok(service.record(request));
    }

    @PostMapping("/{costId}/cancel")
    public ApiResponse<PurchaseCostResponse> cancel(@PathVariable("costId") String costId,
                                                    @RequestBody(required = false) PurchaseOrderEndRequest request) {
        return ApiResponse.ok(service.cancel(costId, request));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiResponse<Void>> invalidBody(HttpMessageNotReadableException exception) {
        return ResponseEntity.badRequest().body(ApiResponse.error("Send the cost as JSON; the amount is a number."));
    }
}
