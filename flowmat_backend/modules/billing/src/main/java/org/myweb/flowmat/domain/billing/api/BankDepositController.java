package org.myweb.flowmat.domain.billing.api;

import java.util.List;
import org.myweb.flowmat.domain.billing.api.dto.response.DepositorMemoryResponse;
import org.myweb.flowmat.domain.billing.application.DepositorMemories;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.BankDepositImportRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.BankDepositImportResponse;
import org.myweb.flowmat.domain.billing.application.BankDepositImportService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Bank statement deposits as customer payments (docs/architecture/adr/ADR-073-bank-deposits.md). */
@RestController
@RequiredArgsConstructor
@RequestMapping("/customer-payments/bank-import")
public class BankDepositController {

    private final BankDepositImportService service;
    private final DepositorMemories memories;

    @PostMapping
    public ApiResponse<BankDepositImportResponse> importDeposits(@RequestBody(required = false) BankDepositImportRequest request) {
        return ApiResponse.ok(service.importDeposits(request));
    }

    /** The depositor names remembered for the project (ADR-093). */
    @GetMapping("/depositors")
    public ApiResponse<List<DepositorMemoryResponse>> depositors(@RequestParam(value = "projectId", required = false) String projectId) {
        return ApiResponse.ok(memories.list(projectId));
    }

    @DeleteMapping("/depositors/{memoryId}")
    public ApiResponse<Void> forget(@PathVariable("memoryId") String memoryId,
                                    @RequestParam(value = "projectId", required = false) String projectId) {
        memories.forget(projectId, memoryId);
        return ApiResponse.ok(null);
    }
}
