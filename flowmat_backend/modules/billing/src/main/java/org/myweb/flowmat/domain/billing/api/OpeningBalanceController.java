package org.myweb.flowmat.domain.billing.api;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.OpeningBalancesRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.OpeningBalanceResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.OpeningBalancesResponse;
import org.myweb.flowmat.domain.billing.application.OpeningBalanceService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** What was owed before the company moved in (docs/architecture/adr/ADR-126-opening-balances.md). Cancelled as the invoices they are. */
@RestController
@RequiredArgsConstructor
@RequestMapping("/opening-balances")
public class OpeningBalanceController {
    private final OpeningBalanceService service;

    @GetMapping
    public ApiResponse<List<OpeningBalanceResponse>> list(@RequestParam(value = "projectId", required = false) String projectId,
                                                          @RequestParam(value = "side", required = false) String side) {
        return ApiResponse.ok(service.list(projectId, side));
    }

    @PostMapping
    public ApiResponse<OpeningBalancesResponse> enter(@RequestBody(required = false) OpeningBalancesRequest request) {
        return ApiResponse.ok(service.enter(request));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiResponse<Void>> invalidBody(HttpMessageNotReadableException exception) {
        return ResponseEntity.badRequest().body(ApiResponse.error("Send it as JSON; dates are like 2026-12-01."));
    }
}
