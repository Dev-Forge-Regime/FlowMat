package org.myweb.flowmat.domain.billing.api;

import java.time.LocalDate;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.BillingProfileRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.InvoiceCancelRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.SalesInvoiceRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.BillingProfileResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.InvoiceCandidateResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.SalesInvoiceResponse;
import org.myweb.flowmat.domain.billing.application.BillingProfileService;
import org.myweb.flowmat.domain.billing.application.SalesInvoiceService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** The company's business details and sales invoices (docs/architecture/adr/ADR-056-sales-invoices.md). */
@RestController
@RequiredArgsConstructor
public class BillingController {

    private final BillingProfileService profiles;
    private final SalesInvoiceService invoices;

    /** The company's details; data is null before they are first saved. */
    @GetMapping("/billing-profiles/{projectId}")
    public ApiResponse<BillingProfileResponse> profile(@PathVariable("projectId") String projectId) {
        return ApiResponse.ok(profiles.get(projectId).orElse(null));
    }

    @PutMapping("/billing-profiles/{projectId}")
    public ApiResponse<BillingProfileResponse> saveProfile(@PathVariable("projectId") String projectId,
                                                           @RequestBody(required = false) BillingProfileRequest request) {
        return ApiResponse.ok(profiles.save(projectId, request));
    }

    @GetMapping("/sales-invoices")
    public ApiResponse<List<SalesInvoiceResponse>> list(@RequestParam(value = "projectId", required = false) String projectId,
                                                        @RequestParam(value = "partnerId", required = false) String partnerId,
                                                        @RequestParam(value = "status", required = false) String status) {
        return ApiResponse.ok(invoices.list(projectId, partnerId, status));
    }

    @GetMapping("/sales-invoices/candidates")
    public ApiResponse<List<InvoiceCandidateResponse>> candidates(@RequestParam(value = "projectId", required = false) String projectId,
                                                                  @RequestParam(value = "partnerId", required = false) String partnerId) {
        return ApiResponse.ok(invoices.candidates(projectId, partnerId));
    }

    /** The issued invoices of a period as CSV for tax invoices (ADR-056 decision 9). */
    @GetMapping(value = "/sales-invoices/tax-export", produces = "text/csv")
    public ResponseEntity<String> taxExport(@RequestParam(value = "projectId", required = false) String projectId,
                                            @RequestParam(value = "from", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                            @RequestParam(value = "to", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        String csv = invoices.taxExport(projectId, from, to);
        return ResponseEntity.ok()
            .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"sales-invoices-" + from + "-" + to + ".csv\"")
            .contentType(new MediaType("text", "csv", java.nio.charset.StandardCharsets.UTF_8))
            .body("﻿" + csv);
    }

    @GetMapping("/sales-invoices/{invoiceId}")
    public ApiResponse<SalesInvoiceResponse> get(@PathVariable("invoiceId") String invoiceId) {
        return ApiResponse.ok(invoices.get(invoiceId));
    }

    @PostMapping("/sales-invoices")
    public ApiResponse<SalesInvoiceResponse> issue(@RequestBody(required = false) SalesInvoiceRequest request) {
        return ApiResponse.ok(invoices.issue(request));
    }

    @PostMapping("/sales-invoices/{invoiceId}/cancel")
    public ApiResponse<SalesInvoiceResponse> cancel(@PathVariable("invoiceId") String invoiceId,
                                                    @RequestBody(required = false) InvoiceCancelRequest request) {
        return ApiResponse.ok(invoices.cancel(invoiceId, request));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiResponse<Void>> invalidBody(HttpMessageNotReadableException exception) {
        return ResponseEntity.badRequest()
            .body(ApiResponse.error("Send it as JSON; dates are like 2026-12-01 and expectedVersion is a whole number."));
    }
}
