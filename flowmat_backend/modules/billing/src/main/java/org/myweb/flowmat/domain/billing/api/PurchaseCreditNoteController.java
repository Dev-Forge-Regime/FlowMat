package org.myweb.flowmat.domain.billing.api;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.InvoiceCancelRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.PurchaseCreditNoteRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.PurchaseCreditPreviewRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.SupplierRefundRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.PurchaseCreditLineResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.PurchaseCreditNoteResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.PurchaseCreditPreviewResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.SupplierRefundPageResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.SupplierRefundResponse;
import org.myweb.flowmat.domain.billing.application.PurchaseCreditNoteService;
import org.myweb.flowmat.domain.billing.application.SupplierRefundService;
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

/** Suppliers' credit notes and the money they give back (docs/architecture/adr/ADR-107-purchase-credit-notes.md). */
@RestController
@RequiredArgsConstructor
public class PurchaseCreditNoteController {

    private final PurchaseCreditNoteService creditNotes;
    private final SupplierRefundService refunds;

    @GetMapping("/purchase-invoices/{invoiceId}/credit-lines")
    public ApiResponse<List<PurchaseCreditLineResponse>> creditLines(@PathVariable("invoiceId") String invoiceId) {
        return ApiResponse.ok(creditNotes.creditLines(invoiceId));
    }

    @GetMapping("/purchase-credit-notes")
    public ApiResponse<List<PurchaseCreditNoteResponse>> list(@RequestParam(value = "projectId", required = false) String projectId,
                                                              @RequestParam(value = "invoiceId", required = false) String invoiceId) {
        return ApiResponse.ok(creditNotes.list(projectId, invoiceId));
    }

    @PostMapping("/purchase-credit-notes/preview")
    public ApiResponse<PurchaseCreditPreviewResponse> preview(@RequestBody(required = false) PurchaseCreditPreviewRequest request) {
        return ApiResponse.ok(creditNotes.preview(request));
    }

    @PostMapping("/purchase-credit-notes")
    public ApiResponse<PurchaseCreditNoteResponse> record(@RequestBody(required = false) PurchaseCreditNoteRequest request) {
        return ApiResponse.ok(creditNotes.record(request));
    }

    @PostMapping("/purchase-credit-notes/{creditNoteId}/cancel")
    public ApiResponse<PurchaseCreditNoteResponse> cancel(@PathVariable("creditNoteId") String creditNoteId,
                                                          @RequestBody(required = false) InvoiceCancelRequest request) {
        return ApiResponse.ok(creditNotes.cancel(creditNoteId, request == null ? null : request.reason()));
    }

    @GetMapping("/supplier-refunds")
    public ApiResponse<List<SupplierRefundResponse>> refunds(@RequestParam(value = "projectId", required = false) String projectId) {
        return ApiResponse.ok(refunds.list(projectId));
    }

    @GetMapping("/supplier-refunds/search")
    public ApiResponse<SupplierRefundPageResponse> searchRefunds(@RequestParam(value = "projectId", required = false) String projectId,
                                                                 @RequestParam(value = "q", required = false) String text,
                                                                 @RequestParam(value = "limit", required = false) Integer limit,
                                                                 @RequestParam(value = "cursor", required = false) String cursor) {
        return ApiResponse.ok(refunds.search(projectId, text, limit, cursor));
    }

    @PostMapping("/supplier-refunds")
    public ApiResponse<SupplierRefundResponse> refund(@RequestBody(required = false) SupplierRefundRequest request) {
        return ApiResponse.ok(refunds.record(request));
    }

    @PostMapping("/supplier-refunds/{refundId}/cancel")
    public ApiResponse<SupplierRefundResponse> cancelRefund(@PathVariable("refundId") String refundId,
                                                            @RequestBody(required = false) InvoiceCancelRequest request) {
        return ApiResponse.ok(refunds.cancel(refundId, request == null ? null : request.reason()));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiResponse<Void>> invalidBody(HttpMessageNotReadableException exception) {
        return ResponseEntity.badRequest().body(ApiResponse.error("Send it as JSON; dates are like 2026-12-01 and amounts are numbers."));
    }
}
