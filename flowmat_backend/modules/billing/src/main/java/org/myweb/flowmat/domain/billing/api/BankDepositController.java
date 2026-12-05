package org.myweb.flowmat.domain.billing.api;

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

    @PostMapping
    public ApiResponse<BankDepositImportResponse> importDeposits(@RequestBody(required = false) BankDepositImportRequest request) {
        return ApiResponse.ok(service.importDeposits(request));
    }
}
