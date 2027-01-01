package org.myweb.flowmat.domain.billing.api;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.InvoiceCancelRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.WriteOffRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.WriteOffResponse;
import org.myweb.flowmat.domain.billing.application.WriteOffService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 대손 처리(docs/architecture/adr/ADR-075-bad-debt.md). */
@RestController
@RequiredArgsConstructor
@RequestMapping("/sales-write-offs")
public class WriteOffController {

    private final WriteOffService service;

    @GetMapping
    public ApiResponse<List<WriteOffResponse>> list(@RequestParam(value = "projectId", required = false) String projectId,
                                                    @RequestParam(value = "invoiceId", required = false) String invoiceId) {
        return ApiResponse.ok(service.list(projectId, invoiceId));
    }

    @PostMapping
    public ApiResponse<WriteOffResponse> writeOff(@RequestBody(required = false) WriteOffRequest request) {
        return ApiResponse.ok(service.writeOff(request));
    }

    @PostMapping("/{writeOffId}/cancel")
    public ApiResponse<WriteOffResponse> cancel(@PathVariable("writeOffId") String writeOffId,
                                                @RequestBody(required = false) InvoiceCancelRequest request) {
        return ApiResponse.ok(service.cancel(writeOffId, request));
    }
}
