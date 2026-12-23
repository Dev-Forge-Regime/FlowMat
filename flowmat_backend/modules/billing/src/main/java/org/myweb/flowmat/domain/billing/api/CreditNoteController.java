package org.myweb.flowmat.domain.billing.api;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.CreditNoteRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.CreditPreviewRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.InvoiceCancelRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.AllowanceLineResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.CreditCandidateResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.CreditNoteResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.CreditPreviewResponse;
import org.myweb.flowmat.domain.billing.application.CreditNoteService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Credit notes that take customer returns off sales invoices (docs/architecture/adr/ADR-070-sales-credit-notes.md). */
@RestController
@RequiredArgsConstructor
public class CreditNoteController {

    private final CreditNoteService service;

    @GetMapping("/sales-credit-notes")
    public ApiResponse<List<CreditNoteResponse>> list(@RequestParam(value = "projectId", required = false) String projectId,
                                                      @RequestParam(value = "invoiceId", required = false) String invoiceId) {
        return ApiResponse.ok(service.list(projectId, invoiceId));
    }

    @GetMapping("/sales-invoices/{invoiceId}/credit-candidates")
    public ApiResponse<List<CreditCandidateResponse>> candidates(@PathVariable("invoiceId") String invoiceId) {
        return ApiResponse.ok(service.candidates(invoiceId));
    }

    /** The invoice's lines and what a price reduction can still take off each (ADR-094). */
    @GetMapping("/sales-invoices/{invoiceId}/allowance-lines")
    public ApiResponse<List<AllowanceLineResponse>> allowanceLines(@PathVariable("invoiceId") String invoiceId) {
        return ApiResponse.ok(service.allowanceLines(invoiceId));
    }

    /** What a credit note would come to and which payments it would release, before issuing it (ADR-092). */
    @PostMapping("/sales-credit-notes/preview")
    public ApiResponse<CreditPreviewResponse> preview(@RequestBody(required = false) CreditPreviewRequest request) {
        return ApiResponse.ok(service.preview(request));
    }

    @PostMapping("/sales-credit-notes")
    public ApiResponse<CreditNoteResponse> issue(@RequestBody(required = false) CreditNoteRequest request) {
        return ApiResponse.ok(service.issue(request));
    }

    @PostMapping("/sales-credit-notes/{creditNoteId}/cancel")
    public ApiResponse<CreditNoteResponse> cancel(@PathVariable("creditNoteId") String creditNoteId,
                                                  @RequestBody(required = false) InvoiceCancelRequest request) {
        return ApiResponse.ok(service.cancel(creditNoteId, request));
    }
}
