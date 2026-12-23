package org.myweb.flowmat.domain.billing.api;

import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.BankWithdrawalImportRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.BankWithdrawalImportResponse;
import org.myweb.flowmat.domain.billing.application.BankWithdrawalImportService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Bank statement withdrawals as supplier payments (docs/architecture/adr/ADR-095-bank-withdrawals.md). */
@RestController
@RequiredArgsConstructor
@RequestMapping("/supplier-payments/bank-import")
public class BankWithdrawalController {

    private final BankWithdrawalImportService service;

    @PostMapping
    public ApiResponse<BankWithdrawalImportResponse> importWithdrawals(
            @RequestBody(required = false) BankWithdrawalImportRequest request) {
        return ApiResponse.ok(service.importWithdrawals(request));
    }
}
