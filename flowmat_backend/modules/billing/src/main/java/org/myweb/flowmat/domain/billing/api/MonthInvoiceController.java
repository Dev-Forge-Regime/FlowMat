package org.myweb.flowmat.domain.billing.api;

import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.MonthInvoicesRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.MonthInvoiceResultResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.MonthInvoicesResponse;
import org.myweb.flowmat.domain.billing.application.MonthInvoiceService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** A month's invoices in one go (docs/architecture/adr/ADR-125-month-end-batch.md). */
@RestController
@RequiredArgsConstructor
public class MonthInvoiceController {
    private final MonthInvoiceService service;

    @GetMapping("/sales-invoices/month-end")
    public ApiResponse<MonthInvoicesResponse> waiting(@RequestParam(value = "projectId", required = false) String projectId,
                                                      @RequestParam(value = "month", required = false) String month) {
        return ApiResponse.ok(service.waiting(projectId, month));
    }

    /** 200 also when some or all were skipped; each row says which. */
    @PostMapping("/sales-invoices/month-end")
    public ApiResponse<MonthInvoiceResultResponse> issue(@RequestBody(required = false) MonthInvoicesRequest request) {
        return ApiResponse.ok(service.issue(request));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiResponse<Void>> invalidBody(HttpMessageNotReadableException exception) {
        return ResponseEntity.badRequest().body(ApiResponse.error("Send it as JSON; dates are like 2026-12-01."));
    }
}
