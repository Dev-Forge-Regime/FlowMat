package org.myweb.flowmat.domain.billing.api;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.BankWithdrawalImportRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.BankWithdrawalImportResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.PayeeMemoryResponse;
import org.myweb.flowmat.domain.billing.application.BankWithdrawalImportService;
import org.myweb.flowmat.domain.billing.application.PayeeMemories;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Bank statement withdrawals as supplier payments (docs/architecture/adr/ADR-095-bank-withdrawals.md). */
@RestController
@RequiredArgsConstructor
@RequestMapping("/supplier-payments/bank-import")
public class BankWithdrawalController {

    private final BankWithdrawalImportService service;
    private final PayeeMemories memories;

    @PostMapping
    public ApiResponse<BankWithdrawalImportResponse> importWithdrawals(
            @RequestBody(required = false) BankWithdrawalImportRequest request) {
        return ApiResponse.ok(service.importWithdrawals(request));
    }

    /** The payee names remembered for the project (ADR-097). */
    @GetMapping("/payees")
    public ApiResponse<List<PayeeMemoryResponse>> payees(@RequestParam(value = "projectId", required = false) String projectId) {
        return ApiResponse.ok(memories.list(projectId));
    }

    @DeleteMapping("/payees/{memoryId}")
    public ApiResponse<Void> forget(@PathVariable("memoryId") String memoryId,
                                    @RequestParam(value = "projectId", required = false) String projectId) {
        memories.forget(projectId, memoryId);
        return ApiResponse.ok(null);
    }
}
