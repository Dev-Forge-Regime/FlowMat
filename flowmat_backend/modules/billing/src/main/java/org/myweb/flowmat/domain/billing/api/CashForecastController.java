package org.myweb.flowmat.domain.billing.api;

import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.response.CashForecastResponse;
import org.myweb.flowmat.domain.billing.application.CashForecastService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Money expected in and out by week (docs/architecture/adr/ADR-112-cash-forecast.md). */
@RestController
@RequiredArgsConstructor
public class CashForecastController {

    private final CashForecastService service;

    @GetMapping("/cash-forecast")
    public ApiResponse<CashForecastResponse> forecast(@RequestParam(value = "projectId", required = false) String projectId,
                                                      @RequestParam(value = "weeks", required = false) Integer weeks) {
        return ApiResponse.ok(service.forecast(projectId, weeks));
    }
}
