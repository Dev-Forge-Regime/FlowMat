package org.myweb.flowmat.domain.sales.api;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesOrderActionRequest;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesOrderDatesRequest;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesOrderRequest;
import org.myweb.flowmat.domain.sales.api.dto.response.CreditCheckResponse;
import org.myweb.flowmat.domain.sales.api.dto.response.PastPriceResponse;
import org.myweb.flowmat.domain.sales.api.dto.response.SalesOrderOpenWorkOrder;
import org.myweb.flowmat.domain.sales.api.dto.response.SalesOrderResponse;
import org.myweb.flowmat.domain.sales.application.PastPriceService;
import org.myweb.flowmat.domain.sales.application.SalesOrderService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Quotes and sales orders (docs/architecture/adr/ADR-053-sales-orders.md). */
@RestController
@RequiredArgsConstructor
@RequestMapping("/sales-orders")
public class SalesOrderController {

    private final SalesOrderService service;
    private final PastPriceService pastPrices;

    @GetMapping
    public ApiResponse<List<SalesOrderResponse>> list(@RequestParam(value = "projectId", required = false) String projectId,
                                                      @RequestParam(value = "status", required = false) String status) {
        return ApiResponse.ok(service.list(projectId, status));
    }

    @GetMapping("/past-prices")
    public ApiResponse<List<PastPriceResponse>> pastPrices(@RequestParam(value = "projectId", required = false) String projectId,
                                                           @RequestParam(value = "partnerId", required = false) String partnerId) {
        return ApiResponse.ok(pastPrices.ofCustomer(projectId, partnerId));
    }

    @GetMapping("/{salesOrderId}")
    public ApiResponse<SalesOrderResponse> get(@PathVariable("salesOrderId") String salesOrderId) {
        return ApiResponse.ok(service.get(salesOrderId));
    }

    @PostMapping
    public ApiResponse<SalesOrderResponse> create(@RequestBody(required = false) SalesOrderRequest request) {
        return ApiResponse.ok(service.create(request));
    }

    @PutMapping("/{salesOrderId}")
    public ApiResponse<SalesOrderResponse> update(@PathVariable("salesOrderId") String salesOrderId,
                                                  @RequestBody(required = false) SalesOrderRequest request) {
        return ApiResponse.ok(service.update(salesOrderId, request));
    }

    @GetMapping("/{salesOrderId}/credit")
    public ApiResponse<CreditCheckResponse> credit(@PathVariable("salesOrderId") String salesOrderId) {
        return ApiResponse.ok(service.creditCheck(salesOrderId));
    }

    @GetMapping("/{salesOrderId}/open-work-orders")
    public ApiResponse<List<SalesOrderOpenWorkOrder>> openWorkOrders(@PathVariable("salesOrderId") String salesOrderId) {
        return ApiResponse.ok(service.openWorkOrders(salesOrderId));
    }

    @PostMapping("/{salesOrderId}/confirm")
    public ApiResponse<SalesOrderResponse> confirm(@PathVariable("salesOrderId") String salesOrderId,
                                                   @RequestBody(required = false) SalesOrderActionRequest request) {
        return ApiResponse.ok(service.confirm(salesOrderId, request));
    }

    @PostMapping("/{salesOrderId}/cancel")
    public ApiResponse<SalesOrderResponse> cancel(@PathVariable("salesOrderId") String salesOrderId,
                                                  @RequestBody(required = false) SalesOrderActionRequest request) {
        return ApiResponse.ok(service.cancel(salesOrderId, request));
    }

    @PostMapping("/{salesOrderId}/close")
    public ApiResponse<SalesOrderResponse> close(@PathVariable("salesOrderId") String salesOrderId,
                                                 @RequestBody(required = false) SalesOrderActionRequest request) {
        return ApiResponse.ok(service.close(salesOrderId, request));
    }

    @PostMapping("/{salesOrderId}/due-dates")
    public ApiResponse<SalesOrderResponse> changeDueDates(@PathVariable("salesOrderId") String salesOrderId,
                                                          @RequestBody(required = false) SalesOrderDatesRequest request) {
        return ApiResponse.ok(service.changeDueDates(salesOrderId, request));
    }

    @PostMapping("/{salesOrderId}/reopen")
    public ApiResponse<SalesOrderResponse> reopen(@PathVariable("salesOrderId") String salesOrderId,
                                                  @RequestBody(required = false) SalesOrderActionRequest request) {
        return ApiResponse.ok(service.reopen(salesOrderId, request));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiResponse<Void>> invalidBody(HttpMessageNotReadableException exception) {
        return ResponseEntity.badRequest()
            .body(ApiResponse.error("Send the sales order as JSON; dates are like 2026-12-01, quantities and prices are numbers, and "
                + "expectedVersion is a whole number."));
    }
}
