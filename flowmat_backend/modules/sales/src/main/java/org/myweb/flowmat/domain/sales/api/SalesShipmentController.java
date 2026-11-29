package org.myweb.flowmat.domain.sales.api;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesShipmentCancelRequest;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesShipmentRequest;
import org.myweb.flowmat.domain.sales.api.dto.response.SalesShipmentResponse;
import org.myweb.flowmat.domain.sales.api.dto.response.ShippingOptionsResponse;
import org.myweb.flowmat.domain.sales.application.SalesShipmentService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Shipments of confirmed sales orders and the stock they can leave from (docs/architecture/adr/ADR-054-sales-shipments.md). */
@RestController
@RequiredArgsConstructor
public class SalesShipmentController {

    private final SalesShipmentService service;

    @GetMapping("/sales-shipments")
    public ApiResponse<List<SalesShipmentResponse>> list(@RequestParam(value = "projectId", required = false) String projectId,
                                                         @RequestParam(value = "salesOrderId", required = false) String salesOrderId) {
        return ApiResponse.ok(service.list(projectId, salesOrderId));
    }

    @GetMapping("/sales-shipments/{shipmentId}")
    public ApiResponse<SalesShipmentResponse> get(@PathVariable("shipmentId") String shipmentId) {
        return ApiResponse.ok(service.get(shipmentId));
    }

    @PostMapping("/sales-shipments")
    public ApiResponse<SalesShipmentResponse> ship(@RequestBody(required = false) SalesShipmentRequest request) {
        return ApiResponse.ok(service.ship(request));
    }

    @PostMapping("/sales-shipments/{shipmentId}/cancel")
    public ApiResponse<SalesShipmentResponse> cancel(@PathVariable("shipmentId") String shipmentId,
                                                     @RequestBody(required = false) SalesShipmentCancelRequest request) {
        return ApiResponse.ok(service.cancel(shipmentId, request));
    }

    @GetMapping("/sales-orders/{salesOrderId}/shipping-options")
    public ApiResponse<ShippingOptionsResponse> options(@PathVariable("salesOrderId") String salesOrderId) {
        return ApiResponse.ok(service.options(salesOrderId));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiResponse<Void>> invalidBody(HttpMessageNotReadableException exception) {
        return ResponseEntity.badRequest()
            .body(ApiResponse.error("Send the shipment as JSON; shippedOn is a date like 2026-12-01 and quantities are numbers."));
    }
}
