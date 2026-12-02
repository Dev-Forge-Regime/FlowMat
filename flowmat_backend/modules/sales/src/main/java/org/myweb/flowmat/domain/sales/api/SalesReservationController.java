package org.myweb.flowmat.domain.sales.api;

import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesReservationReleaseRequest;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesReservationRequest;
import org.myweb.flowmat.domain.sales.api.dto.response.ReservationOptionsResponse;
import org.myweb.flowmat.domain.sales.api.dto.response.SalesOrderResponse;
import org.myweb.flowmat.domain.sales.application.SalesReservationService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** Stock held for sales order lines (docs/architecture/adr/ADR-066-sales-order-reservations.md). */
@RestController
@RequiredArgsConstructor
public class SalesReservationController {

    private final SalesReservationService service;

    @GetMapping("/sales-orders/{salesOrderId}/reservation-options")
    public ApiResponse<ReservationOptionsResponse> options(@PathVariable("salesOrderId") String salesOrderId) {
        return ApiResponse.ok(service.options(salesOrderId));
    }

    @PostMapping("/sales-order-reservations")
    public ApiResponse<SalesOrderResponse> reserve(@RequestBody(required = false) SalesReservationRequest request) {
        return ApiResponse.ok(service.reserve(request));
    }

    @PostMapping("/sales-order-reservations/{reservationId}/release")
    public ApiResponse<SalesOrderResponse> release(@PathVariable("reservationId") String reservationId,
                                                   @RequestBody(required = false) SalesReservationReleaseRequest request) {
        return ApiResponse.ok(service.release(reservationId, request));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiResponse<Void>> invalidBody(HttpMessageNotReadableException exception) {
        return ResponseEntity.badRequest().body(ApiResponse.error("Send the stock to hold as JSON; quantities are numbers."));
    }
}
