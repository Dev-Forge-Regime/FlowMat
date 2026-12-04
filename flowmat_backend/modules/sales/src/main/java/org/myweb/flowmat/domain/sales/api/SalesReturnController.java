package org.myweb.flowmat.domain.sales.api;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesReturnRequest;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesShipmentCancelRequest;
import org.myweb.flowmat.domain.sales.api.dto.response.SalesReturnResponse;
import org.myweb.flowmat.domain.sales.application.SalesReturnService;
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

/** Customer returns of shipped stock (docs/architecture/adr/ADR-069-sales-returns.md). */
@RestController
@RequiredArgsConstructor
@RequestMapping("/sales-returns")
public class SalesReturnController {

    private final SalesReturnService service;

    @GetMapping
    public ApiResponse<List<SalesReturnResponse>> list(@RequestParam(value = "projectId", required = false) String projectId,
                                                       @RequestParam(value = "salesOrderId", required = false) String salesOrderId) {
        return ApiResponse.ok(service.list(projectId, salesOrderId));
    }

    @PostMapping
    public ApiResponse<SalesReturnResponse> create(@RequestBody(required = false) SalesReturnRequest request) {
        return ApiResponse.ok(service.create(request));
    }

    @PostMapping("/{returnId}/cancel")
    public ApiResponse<SalesReturnResponse> cancel(@PathVariable("returnId") String returnId,
                                                   @RequestBody(required = false) SalesShipmentCancelRequest request) {
        return ApiResponse.ok(service.cancel(returnId, request));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiResponse<Void>> invalidBody(HttpMessageNotReadableException exception) {
        return ResponseEntity.badRequest()
            .body(ApiResponse.error("Send the return as JSON; returnedOn is like 2026-12-01, quantity is a number and replace is true or false."));
    }
}
