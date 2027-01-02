package org.myweb.flowmat.domain.sales.api;

import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.api.dto.request.OrderPurchaseRequest;
import org.myweb.flowmat.domain.sales.api.dto.response.OrderPurchasesResponse;
import org.myweb.flowmat.domain.sales.application.OrderPurchaseService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** Buying what a sales order is short of (docs/architecture/adr/ADR-115-purchase-from-order.md). */
@RestController
@RequiredArgsConstructor
public class OrderPurchaseController {

    private final OrderPurchaseService service;

    @GetMapping("/sales-orders/{salesOrderId}/purchases")
    public ApiResponse<OrderPurchasesResponse> get(@PathVariable("salesOrderId") String salesOrderId) {
        return ApiResponse.ok(service.get(salesOrderId));
    }

    @PostMapping("/sales-orders/{salesOrderId}/purchases")
    public ApiResponse<OrderPurchasesResponse> buy(@PathVariable("salesOrderId") String salesOrderId,
                                                   @RequestBody(required = false) OrderPurchaseRequest request) {
        return ApiResponse.ok(service.buy(salesOrderId, request));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiResponse<Void>> invalidBody(HttpMessageNotReadableException exception) {
        return ResponseEntity.badRequest().body(ApiResponse.error("Send what to buy as JSON; quantities are numbers."));
    }
}
