package org.myweb.flowmat.domain.partner.api;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.partner.api.dto.request.PartnerRequest;
import org.myweb.flowmat.domain.partner.api.dto.response.PartnerResponse;
import org.myweb.flowmat.domain.partner.application.PartnerService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** A project's customers and suppliers in one list (docs/architecture/adr/ADR-051-partner.md). */
@RestController
@RequiredArgsConstructor
@RequestMapping("/partners")
public class PartnerController {

    private final PartnerService service;

    @GetMapping
    public ApiResponse<List<PartnerResponse>> list(@RequestParam(value = "projectId", required = false) String projectId,
                                                   @RequestParam(value = "role", required = false) String role,
                                                   @RequestParam(value = "q", required = false) String search,
                                                   @RequestParam(value = "includeInactive", defaultValue = "false") boolean includeInactive) {
        return ApiResponse.ok(service.list(projectId, role, search, includeInactive));
    }

    @GetMapping("/{partnerId}")
    public ApiResponse<PartnerResponse> get(@PathVariable("partnerId") String partnerId) {
        return ApiResponse.ok(service.get(partnerId));
    }

    @PostMapping
    public ApiResponse<PartnerResponse> create(@RequestBody(required = false) PartnerRequest request) {
        return ApiResponse.ok(service.create(request));
    }

    @PutMapping("/{partnerId}")
    public ApiResponse<PartnerResponse> update(@PathVariable("partnerId") String partnerId,
                                               @RequestBody(required = false) PartnerRequest request) {
        return ApiResponse.ok(service.update(partnerId, request));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiResponse<Void>> invalidBody(HttpMessageNotReadableException exception) {
        return ResponseEntity.badRequest()
            .body(ApiResponse.error("Send the partner as JSON; customer, supplier and active are true or false, paymentTermsDays "
                + "is a number of days, and expectedVersion is a whole number."));
    }
}
