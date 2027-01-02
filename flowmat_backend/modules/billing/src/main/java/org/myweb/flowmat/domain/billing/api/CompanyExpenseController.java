package org.myweb.flowmat.domain.billing.api;

import java.time.LocalDate;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.CompanyExpenseRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.ExpensePlanRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.InvoiceCancelRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.CashBookResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.CompanyExpenseResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.ExpensePlanResponse;
import org.myweb.flowmat.domain.billing.application.CompanyExpenseService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Company expenses, monthly plans and the cash book (docs/architecture/adr/ADR-122-company-expenses.md). */
@RestController
@RequiredArgsConstructor
public class CompanyExpenseController {

    private final CompanyExpenseService service;

    @GetMapping("/company-expenses")
    public ApiResponse<List<CompanyExpenseResponse>> list(@RequestParam(value = "projectId", required = false) String projectId,
        @RequestParam(value = "from", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
        @RequestParam(value = "to", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return ApiResponse.ok(service.list(projectId, from, to));
    }

    @PostMapping("/company-expenses")
    public ApiResponse<CompanyExpenseResponse> record(@RequestBody(required = false) CompanyExpenseRequest request) {
        return ApiResponse.ok(service.record(request));
    }

    @PostMapping("/company-expenses/{expenseId}/cancel")
    public ApiResponse<CompanyExpenseResponse> cancel(@PathVariable("expenseId") String expenseId,
                                                      @RequestBody(required = false) InvoiceCancelRequest request) {
        return ApiResponse.ok(service.cancel(expenseId, request == null ? null : request.reason()));
    }

    @GetMapping("/expense-plans")
    public ApiResponse<List<ExpensePlanResponse>> plans(@RequestParam(value = "projectId", required = false) String projectId) {
        return ApiResponse.ok(service.plans(projectId));
    }

    @PostMapping("/expense-plans")
    public ApiResponse<ExpensePlanResponse> addPlan(@RequestBody(required = false) ExpensePlanRequest request) {
        return ApiResponse.ok(service.addPlan(request));
    }

    @PutMapping("/expense-plans/{expensePlanId}")
    public ApiResponse<ExpensePlanResponse> changePlan(@PathVariable("expensePlanId") String expensePlanId,
                                                       @RequestBody(required = false) ExpensePlanRequest request) {
        return ApiResponse.ok(service.changePlan(expensePlanId, request));
    }

    @GetMapping("/cash-book")
    public ApiResponse<CashBookResponse> cashBook(@RequestParam(value = "projectId", required = false) String projectId,
        @RequestParam(value = "from", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
        @RequestParam(value = "to", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return ApiResponse.ok(service.cashBook(projectId, from, to));
    }
}
