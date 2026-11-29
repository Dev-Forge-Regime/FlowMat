package org.myweb.flowmat.domain.billing.api;

import java.time.LocalDate;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.AccountingProfileRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.AccountingProfileResponse;
import org.myweb.flowmat.domain.billing.application.AccountingExportService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Account codes and the journal export for an accounting program (docs/architecture/adr/ADR-061-accounting-export.md). */
@RestController
@RequiredArgsConstructor
public class AccountingController {
    private final AccountingExportService accounting;

    @GetMapping("/accounting-profiles/{projectId}")
    public ApiResponse<AccountingProfileResponse> profile(@PathVariable("projectId") String projectId) {
        return ApiResponse.ok(accounting.profile(projectId));
    }

    @PutMapping("/accounting-profiles/{projectId}")
    public ApiResponse<AccountingProfileResponse> save(@PathVariable("projectId") String projectId,
                                                       @RequestBody(required = false) AccountingProfileRequest request) {
        return ApiResponse.ok(accounting.save(projectId, request));
    }

    /** The period's journal lines as CSV, with a byte order mark so spreadsheet programs read the Korean names (ADR-061 decision 1). */
    @GetMapping(value = "/accounting-export", produces = "text/csv")
    public ResponseEntity<String> export(@RequestParam(value = "projectId", required = false) String projectId,
                                         @RequestParam(value = "from", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                         @RequestParam(value = "to", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        String csv = accounting.export(projectId, from, to);
        return ResponseEntity.ok()
            .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"journal-" + from + "-" + to + ".csv\"")
            .contentType(new MediaType("text", "csv", java.nio.charset.StandardCharsets.UTF_8))
            .body("﻿" + csv);
    }
}
