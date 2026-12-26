package org.myweb.flowmat.domain.quality.api;

import jakarta.validation.Valid;
import java.time.OffsetDateTime;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.quality.api.dto.request.DefectCreateRequest;
import org.myweb.flowmat.domain.quality.api.dto.request.DefectResolveRequest;
import org.myweb.flowmat.domain.quality.api.dto.response.DefectPageResponse;
import org.myweb.flowmat.domain.quality.api.dto.response.DefectResponse;
import org.myweb.flowmat.domain.quality.application.QualitySearchService;
import org.myweb.flowmat.domain.quality.application.QualityService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Defects (docs/domain/quality-inspection.md). Logging one moves no stock. */
@RestController
@RequiredArgsConstructor
@RequestMapping("/defects")
public class DefectController {

    private final QualityService qualityService;
    private final QualitySearchService searchService;

    @GetMapping
    public ApiResponse<List<DefectResponse>> listDefects(
        @RequestParam("projectId") String projectId,
        @RequestParam(value = "productionRunId", required = false) String productionRunId,
        @RequestParam(value = "lotId", required = false) String lotId,
        @RequestParam(value = "itemId", required = false) String itemId,
        @RequestParam(value = "openOnly", defaultValue = "false") boolean openOnly
    ) {
        return ApiResponse.ok(qualityService.listDefects(projectId, productionRunId, lotId, itemId, openOnly));
    }

    /** A page of the defects made since a time, newest first (docs/architecture/adr/ADR-103-list-paging.md). */
    @GetMapping("/search")
    public ApiResponse<DefectPageResponse> search(
        @RequestParam(value = "projectId", required = false) String projectId,
        @RequestParam(value = "from", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) OffsetDateTime from,
        @RequestParam(value = "limit", required = false) Integer limit,
        @RequestParam(value = "cursor", required = false) String cursor
    ) {
        return ApiResponse.ok(searchService.searchDefects(projectId, from, limit, cursor));
    }

    @PostMapping
    public ApiResponse<DefectResponse> logDefect(@Valid @RequestBody DefectCreateRequest request) {
        return ApiResponse.ok(qualityService.logDefect(request));
    }

    @PostMapping("/{defectLogId}/resolve")
    public ApiResponse<DefectResponse> resolveDefect(
        @PathVariable("defectLogId") String defectLogId,
        @Valid @RequestBody DefectResolveRequest request
    ) {
        return ApiResponse.ok(qualityService.resolveDefect(defectLogId, request));
    }
}
