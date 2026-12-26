package org.myweb.flowmat.domain.billing.api;

import java.time.LocalDate;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.PaymentReleaseRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.PaymentApplyRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.PaymentCancelRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.PurchaseInvoiceRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.SupplierPaymentRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.UnbilledCloseManyRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.UnbilledCloseRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.ClosedReceiptPageResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.UnbilledStateResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.PayableResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.PurchaseCandidateResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.PurchaseInvoiceResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.SupplierPaymentResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.UnbilledSupplierResponse;
import org.myweb.flowmat.domain.billing.application.PayableService;
import org.myweb.flowmat.domain.billing.application.PurchaseInvoiceService;
import org.myweb.flowmat.domain.billing.application.SupplierPaymentService;
import org.myweb.flowmat.domain.billing.application.UnbilledReceiptService;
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

/** Purchase invoices from receipts, payments to suppliers and what is owed to each (docs/architecture/adr/ADR-058-purchase-invoices.md). */
@RestController
@RequiredArgsConstructor
public class PurchaseInvoiceController {

    private final PurchaseInvoiceService invoices;
    private final SupplierPaymentService payments;
    private final PayableService payables;
    private final UnbilledReceiptService unbilled;
    private final org.myweb.flowmat.domain.billing.application.UnbilledCloseService closing;
    private final org.myweb.flowmat.domain.billing.application.ReturnCredits returnCredits;

    @GetMapping("/purchase-invoices")
    public ApiResponse<List<PurchaseInvoiceResponse>> list(@RequestParam(value = "projectId", required = false) String projectId,
                                                           @RequestParam(value = "partnerId", required = false) String partnerId,
                                                           @RequestParam(value = "status", required = false) String status) {
        return ApiResponse.ok(invoices.list(projectId, partnerId, status));
    }

    @GetMapping("/purchase-invoices/candidates")
    public ApiResponse<List<PurchaseCandidateResponse>> candidates(@RequestParam(value = "projectId", required = false) String projectId,
                                                                   @RequestParam(value = "partnerId", required = false) String partnerId) {
        return ApiResponse.ok(invoices.candidates(projectId, partnerId));
    }

    /** What was received and is on no supplier invoice yet, by supplier (ADR-101). It is in no payable balance. */
    @GetMapping("/purchase-invoices/unbilled")
    public ApiResponse<List<UnbilledSupplierResponse>> unbilled(@RequestParam(value = "projectId", required = false) String projectId,
                                                                @RequestParam(value = "asOf", required = false)
                                                                @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate asOf) {
        return ApiResponse.ok(unbilled.unbilled(projectId, asOf));
    }

    /** The same list, every receipt of it, as CSV (ADR-101, as of a day). */
    @GetMapping(value = "/purchase-invoices/unbilled/export", produces = "text/csv")
    public ResponseEntity<String> unbilledExport(@RequestParam(value = "projectId", required = false) String projectId,
                                                 @RequestParam(value = "asOf", required = false)
                                                 @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate asOf) {
        String csv = unbilled.export(projectId, asOf);
        return ResponseEntity.ok()
            .header(org.springframework.http.HttpHeaders.CONTENT_DISPOSITION,
                "attachment; filename=\"unbilled-receipts" + (asOf == null ? "" : "-" + asOf) + ".csv\"")
            .contentType(new org.springframework.http.MediaType("text", "csv", java.nio.charset.StandardCharsets.UTF_8))
            .body("\uFEFF" + csv);
    }

    /** Says no supplier invoice will come for a receipt (ADR-106). */
    @PostMapping("/purchase-invoices/unbilled/{receiptId}/close")
    public ApiResponse<UnbilledStateResponse> close(@PathVariable("receiptId") String receiptId,
                                                    @RequestBody(required = false) UnbilledCloseRequest request) {
        return ApiResponse.ok(closing.close(receiptId, request));
    }

    /** Closes several receipts with one reason, all or none (ADR-106 decision 9). */
    @PostMapping("/purchase-invoices/unbilled/close")
    public ApiResponse<List<UnbilledStateResponse>> closeMany(@RequestBody(required = false) UnbilledCloseManyRequest request) {
        return ApiResponse.ok(closing.closeMany(request));
    }

    @PostMapping("/purchase-invoices/unbilled/{receiptId}/reopen")
    public ApiResponse<UnbilledStateResponse> reopen(@PathVariable("receiptId") String receiptId,
                                                     @RequestBody(required = false) UnbilledCloseRequest request) {
        return ApiResponse.ok(closing.reopen(receiptId, request));
    }

    @GetMapping("/purchase-invoices/unbilled/closed")
    public ApiResponse<ClosedReceiptPageResponse> closed(@RequestParam(value = "projectId", required = false) String projectId,
                                                         @RequestParam(value = "limit", required = false) Integer limit,
                                                         @RequestParam(value = "cursor", required = false) String cursor) {
        return ApiResponse.ok(closing.list(projectId, limit, cursor));
    }

    @GetMapping("/purchase-invoices/{invoiceId}")
    public ApiResponse<PurchaseInvoiceResponse> get(@PathVariable("invoiceId") String invoiceId) {
        return ApiResponse.ok(invoices.get(invoiceId));
    }

    @PostMapping("/purchase-invoices")
    public ApiResponse<PurchaseInvoiceResponse> record(@RequestBody(required = false) PurchaseInvoiceRequest request) {
        return ApiResponse.ok(invoices.record(request));
    }

    @PostMapping("/purchase-invoices/{invoiceId}/cancel")
    public ApiResponse<PurchaseInvoiceResponse> cancel(@PathVariable("invoiceId") String invoiceId,
                                                       @RequestBody(required = false) PaymentCancelRequest request) {
        return ApiResponse.ok(invoices.cancel(invoiceId, request == null ? null : request.reason()));
    }

    @GetMapping("/supplier-payments")
    public ApiResponse<List<SupplierPaymentResponse>> payments(@RequestParam(value = "projectId", required = false) String projectId,
                                                               @RequestParam(value = "partnerId", required = false) String partnerId) {
        return ApiResponse.ok(payments.list(projectId, partnerId));
    }

    @GetMapping("/supplier-payments/{paymentId}")
    public ApiResponse<SupplierPaymentResponse> payment(@PathVariable("paymentId") String paymentId) {
        return ApiResponse.ok(payments.get(paymentId));
    }

    /** Records a payment; allocations left out fill the supplier's invoices that fall due first (ADR-058 decision 5). */
    @PostMapping("/supplier-payments")
    public ApiResponse<SupplierPaymentResponse> pay(@RequestBody(required = false) SupplierPaymentRequest request) {
        return ApiResponse.ok(payments.record(request));
    }

    @PostMapping("/supplier-payments/{paymentId}/allocations")
    public ApiResponse<SupplierPaymentResponse> apply(@PathVariable("paymentId") String paymentId,
                                                      @RequestBody(required = false) PaymentApplyRequest request) {
        return ApiResponse.ok(payments.apply(paymentId, request));
    }

    /** Takes money of a payment back off one purchase invoice (ADR-092). */
    @PostMapping("/supplier-payments/{paymentId}/releases")
    public ApiResponse<SupplierPaymentResponse> release(@PathVariable("paymentId") String paymentId,
                                                        @RequestBody(required = false) PaymentReleaseRequest request) {
        return ApiResponse.ok(payments.release(paymentId, request));
    }

    @PostMapping("/supplier-payments/{paymentId}/cancel")
    public ApiResponse<SupplierPaymentResponse> cancelPayment(@PathVariable("paymentId") String paymentId,
                                                              @RequestBody(required = false) PaymentCancelRequest request) {
        return ApiResponse.ok(payments.cancel(paymentId, request));
    }

    /** What is owed to each supplier on asOf (the project's today when left out), by days past due (ADR-058 decision 6). */
    @GetMapping("/supplier-credits")
    public ApiResponse<java.util.List<org.myweb.flowmat.domain.billing.api.dto.response.CreditOptionResponse>> credits(
        @org.springframework.web.bind.annotation.RequestParam(value = "projectId", required = false) String projectId,
        @org.springframework.web.bind.annotation.RequestParam(value = "partnerId", required = false) String partnerId) {
        return ApiResponse.ok(returnCredits.options(projectId, partnerId));
    }

    @GetMapping("/payables")
    public ApiResponse<List<PayableResponse>> payables(@RequestParam(value = "projectId", required = false) String projectId,
                                                       @RequestParam(value = "asOf", required = false)
                                                       @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate asOf) {
        return ApiResponse.ok(payables.payables(projectId, asOf));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiResponse<Void>> invalidBody(HttpMessageNotReadableException exception) {
        return ResponseEntity.badRequest().body(ApiResponse.error("Send it as JSON; dates are like 2026-12-01 and amounts are numbers."));
    }
}
