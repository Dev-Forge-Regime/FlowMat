package org.myweb.flowmat.domain.billing.api;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.response.CustomerPaymentPageResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.CustomerPaymentResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.SupplierPaymentPageResponse;
import org.myweb.flowmat.domain.billing.application.PaymentSearchService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Payments a page at a time (docs/architecture/adr/ADR-103-list-paging.md). */
@RestController
@RequiredArgsConstructor
public class PaymentSearchController {

    private final PaymentSearchService service;

    /** A page of the payments that match, newest first; with open, only those with money on no invoice. */
    @GetMapping("/customer-payments/search")
    public ApiResponse<CustomerPaymentPageResponse> searchCustomer(@RequestParam(value = "projectId", required = false) String projectId,
        @RequestParam(value = "partnerId", required = false) String partnerId,
        @RequestParam(value = "status", required = false) String status,
        @RequestParam(value = "open", defaultValue = "false") boolean open,
        @RequestParam(value = "q", required = false) String text,
        @RequestParam(value = "limit", required = false) Integer limit,
        @RequestParam(value = "cursor", required = false) String cursor) {
        return ApiResponse.ok(service.searchCustomer(projectId, partnerId, status, open, text, limit, cursor));
    }

    /** Every payment with money neither on an invoice nor refunded, newest first. */
    @GetMapping("/customer-payments/open")
    public ApiResponse<List<CustomerPaymentResponse>> openCustomer(@RequestParam(value = "projectId", required = false) String projectId) {
        return ApiResponse.ok(service.openCustomer(projectId));
    }

    /** A page of the payments that match, newest first; with open, only those with money on no invoice. */
    @GetMapping("/supplier-payments/search")
    public ApiResponse<SupplierPaymentPageResponse> searchSupplier(@RequestParam(value = "projectId", required = false) String projectId,
        @RequestParam(value = "partnerId", required = false) String partnerId,
        @RequestParam(value = "status", required = false) String status,
        @RequestParam(value = "open", defaultValue = "false") boolean open,
        @RequestParam(value = "q", required = false) String text,
        @RequestParam(value = "limit", required = false) Integer limit,
        @RequestParam(value = "cursor", required = false) String cursor) {
        return ApiResponse.ok(service.searchSupplier(projectId, partnerId, status, open, text, limit, cursor));
    }
}
