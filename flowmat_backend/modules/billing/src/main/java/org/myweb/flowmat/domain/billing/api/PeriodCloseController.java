package org.myweb.flowmat.domain.billing.api;

import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.PeriodCloseRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.PeriodClosePreviewResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.PeriodCloseResponse;
import org.myweb.flowmat.domain.billing.application.PeriodCloseService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Closing months (docs/architecture/adr/ADR-102-month-close.md). */
@RestController
@RequiredArgsConstructor
@RequestMapping("/period-closes")
public class PeriodCloseController {

    private final PeriodCloseService service;

    @GetMapping
    public ApiResponse<PeriodCloseResponse> state(@RequestParam(value = "projectId", required = false) String projectId) {
        return ApiResponse.ok(service.state(projectId));
    }

    @GetMapping("/preview")
    public ApiResponse<PeriodClosePreviewResponse> preview(@RequestParam(value = "projectId", required = false) String projectId,
                                                           @RequestParam(value = "throughMonth", required = false) String throughMonth) {
        return ApiResponse.ok(service.preview(projectId, throughMonth));
    }

    @PostMapping
    public ApiResponse<PeriodCloseResponse> close(@RequestBody(required = false) PeriodCloseRequest request) {
        return ApiResponse.ok(service.close(request));
    }

    @PostMapping("/reopen")
    public ApiResponse<PeriodCloseResponse> reopen(@RequestBody(required = false) PeriodCloseRequest request) {
        return ApiResponse.ok(service.reopen(request));
    }
}
