package org.myweb.flowmat.domain.billing.api;

import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.response.TodayWorkResponse;
import org.myweb.flowmat.domain.billing.application.TodayWorkService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** What a project has to do today (docs/architecture/adr/ADR-111-today-work.md). */
@RestController
@RequiredArgsConstructor
public class TodayWorkController {

    private final TodayWorkService service;

    @GetMapping("/today-work")
    public ApiResponse<TodayWorkResponse> today(@RequestParam(value = "projectId", required = false) String projectId) {
        return ApiResponse.ok(service.today(projectId));
    }
}
