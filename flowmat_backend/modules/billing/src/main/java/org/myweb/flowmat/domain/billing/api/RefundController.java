package org.myweb.flowmat.domain.billing.api;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.InvoiceCancelRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.RefundRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.RefundPageResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.RefundResponse;
import org.myweb.flowmat.domain.billing.application.RefundService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 고객 환불(docs/architecture/adr/ADR-076-customer-refunds.md). */
@RestController
@RequiredArgsConstructor
@RequestMapping("/customer-refunds")
public class RefundController {

    private final RefundService service;

    @GetMapping
    public ApiResponse<List<RefundResponse>> list(@RequestParam(value = "projectId", required = false) String projectId) {
        return ApiResponse.ok(service.list(projectId));
    }

    @GetMapping("/search")
    public ApiResponse<RefundPageResponse> search(@RequestParam(value = "projectId", required = false) String projectId,
                                                  @RequestParam(value = "q", required = false) String text,
                                                  @RequestParam(value = "limit", required = false) Integer limit,
                                                  @RequestParam(value = "cursor", required = false) String cursor) {
        return ApiResponse.ok(service.search(projectId, text, limit, cursor));
    }

    @PostMapping
    public ApiResponse<RefundResponse> refund(@RequestBody(required = false) RefundRequest request) {
        return ApiResponse.ok(service.refund(request));
    }

    @PostMapping("/{refundId}/cancel")
    public ApiResponse<RefundResponse> cancel(@PathVariable("refundId") String refundId,
                                              @RequestBody(required = false) InvoiceCancelRequest request) {
        return ApiResponse.ok(service.cancel(refundId, request));
    }
}
