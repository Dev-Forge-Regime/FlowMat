package org.myweb.flowmat.domain.sales.api;

import java.time.LocalDate;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.api.dto.response.SalesMarginResponse;
import org.myweb.flowmat.domain.sales.application.SalesMarginService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 수주 손익(docs/architecture/adr/ADR-077-sales-margins.md), 프로젝트 소유자만. */
@RestController
@RequiredArgsConstructor
@RequestMapping("/sales-margins")
public class SalesMarginController {

    private final SalesMarginService service;

    @GetMapping
    public ApiResponse<List<SalesMarginResponse>> margins(
        @RequestParam(value = "projectId", required = false) String projectId,
        @RequestParam(value = "from", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
        @RequestParam(value = "to", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return ApiResponse.ok(service.margins(projectId, from, to));
    }
}
