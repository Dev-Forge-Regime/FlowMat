package org.myweb.flowmat.domain.billing.api;

import java.time.LocalDate;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.response.CustomerStatementsResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.PartnerLedgerResponse;
import org.myweb.flowmat.domain.billing.application.PartnerLedgerService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** One partner's account over a period (docs/architecture/adr/ADR-099-partner-ledger.md). */
@RestController
@RequiredArgsConstructor
public class PartnerLedgerController {

    private final PartnerLedgerService service;

    @GetMapping("/partner-ledger")
    public ApiResponse<PartnerLedgerResponse> ledger(
            @RequestParam(value = "projectId", required = false) String projectId,
            @RequestParam(value = "partnerId", required = false) String partnerId,
            @RequestParam(value = "side", required = false) String side,
            @RequestParam(value = "from", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(value = "to", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return ApiResponse.ok(service.ledger(projectId, partnerId, side, from, to));
    }

    /** Every customer's statement over the period (docs/architecture/adr/ADR-125-month-end-batch.md decision 6). */
    @GetMapping("/partner-ledger/statements")
    public ApiResponse<CustomerStatementsResponse> statements(
            @RequestParam(value = "projectId", required = false) String projectId,
            @RequestParam(value = "from", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(value = "to", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return ApiResponse.ok(service.statements(projectId, from, to));
    }
}
