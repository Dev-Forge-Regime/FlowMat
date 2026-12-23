package org.myweb.flowmat.domain.billing.api;

import java.time.LocalDate;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.CustomerPaymentRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.PaymentApplyRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.PaymentCancelRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.PaymentReleaseRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.CustomerPaymentResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.ReceivableResponse;
import org.myweb.flowmat.domain.billing.application.CustomerPaymentService;
import org.myweb.flowmat.domain.billing.application.ReceivableService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Customer payments, their allocation to sales invoices and what each customer owes (docs/architecture/adr/ADR-057-customer-payments.md). */
@RestController
@RequiredArgsConstructor
public class CustomerPaymentController {

    private final CustomerPaymentService payments;
    private final ReceivableService receivables;

    @GetMapping("/customer-payments")
    public ApiResponse<List<CustomerPaymentResponse>> list(@RequestParam(value = "projectId", required = false) String projectId,
                                                           @RequestParam(value = "partnerId", required = false) String partnerId) {
        return ApiResponse.ok(payments.list(projectId, partnerId));
    }

    @GetMapping("/customer-payments/{paymentId}")
    public ApiResponse<CustomerPaymentResponse> get(@PathVariable("paymentId") String paymentId) {
        return ApiResponse.ok(payments.get(paymentId));
    }

    /** Records a payment; allocations left out fill the customer's invoices that fall due first (ADR-057 decision 3). */
    @PostMapping("/customer-payments")
    public ApiResponse<CustomerPaymentResponse> record(@RequestBody(required = false) CustomerPaymentRequest request) {
        return ApiResponse.ok(payments.record(request));
    }

    /** Puts what is left of a payment on invoices. */
    @PostMapping("/customer-payments/{paymentId}/allocations")
    public ApiResponse<CustomerPaymentResponse> apply(@PathVariable("paymentId") String paymentId,
                                                      @RequestBody(required = false) PaymentApplyRequest request) {
        return ApiResponse.ok(payments.apply(paymentId, request));
    }

    /** Takes money of a payment back off one invoice (ADR-092). */
    @PostMapping("/customer-payments/{paymentId}/releases")
    public ApiResponse<CustomerPaymentResponse> release(@PathVariable("paymentId") String paymentId,
                                                        @RequestBody(required = false) PaymentReleaseRequest request) {
        return ApiResponse.ok(payments.release(paymentId, request));
    }

    @PostMapping("/customer-payments/{paymentId}/cancel")
    public ApiResponse<CustomerPaymentResponse> cancel(@PathVariable("paymentId") String paymentId,
                                                       @RequestBody(required = false) PaymentCancelRequest request) {
        return ApiResponse.ok(payments.cancel(paymentId, request));
    }

    /** What each customer owes on asOf (the project's today when left out), by days past due (ADR-057 decision 5). */
    @GetMapping("/receivables")
    public ApiResponse<List<ReceivableResponse>> receivables(@RequestParam(value = "projectId", required = false) String projectId,
                                                             @RequestParam(value = "asOf", required = false)
                                                             @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate asOf) {
        return ApiResponse.ok(receivables.receivables(projectId, asOf));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiResponse<Void>> invalidBody(HttpMessageNotReadableException exception) {
        return ResponseEntity.badRequest().body(ApiResponse.error("Send it as JSON; dates are like 2026-12-01 and amounts are numbers."));
    }
}
