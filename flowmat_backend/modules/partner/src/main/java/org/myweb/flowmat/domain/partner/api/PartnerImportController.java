package org.myweb.flowmat.domain.partner.api;

import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.partner.api.dto.request.PartnerImportRequest;
import org.myweb.flowmat.domain.partner.api.dto.response.PartnerImportResponse;
import org.myweb.flowmat.domain.partner.application.PartnerImportService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Partners to and from a spreadsheet (docs/architecture/adr/ADR-063-partner-import.md). */
@RestController
@RequiredArgsConstructor
@RequestMapping("/partners/import")
public class PartnerImportController {

    private final PartnerImportService service;

    /** Adds and changes partners from a file's rows, all or none; a dry run only says what would happen. */
    @PostMapping
    public ApiResponse<PartnerImportResponse> importPartners(@Valid @RequestBody(required = false) PartnerImportRequest request) {
        return ApiResponse.ok(service.importPartners(request));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiResponse<Void>> invalidBody(HttpMessageNotReadableException exception) {
        return ResponseEntity.badRequest()
            .body(ApiResponse.error("Send the rows as JSON text cells; dryRun is true or false and skipRows are row numbers."));
    }
}
