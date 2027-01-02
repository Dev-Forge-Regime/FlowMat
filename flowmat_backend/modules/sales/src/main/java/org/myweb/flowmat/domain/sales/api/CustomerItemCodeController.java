package org.myweb.flowmat.domain.sales.api;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.api.dto.request.CustomerItemCodeRequest;
import org.myweb.flowmat.domain.sales.api.dto.response.CustomerItemCodeResponse;
import org.myweb.flowmat.domain.sales.application.CustomerItemCodeService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.myweb.flowmat.global.sheet.SheetResponse;
import org.myweb.flowmat.domain.sales.application.CustomerItemCodeSheetService;
import org.myweb.flowmat.domain.sales.api.dto.request.CustomerItemCodeSheetRequest;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** What customers call our items (docs/architecture/adr/ADR-119-customer-item-codes.md). */
@RestController
@RequiredArgsConstructor
@RequestMapping("/customer-item-codes")
public class CustomerItemCodeController {

    private final CustomerItemCodeService service;
    private final CustomerItemCodeSheetService sheets;

    @GetMapping
    public ApiResponse<List<CustomerItemCodeResponse>> list(@RequestParam(value = "projectId", required = false) String projectId,
                                                            @RequestParam(value = "partnerId", required = false) String partnerId) {
        return ApiResponse.ok(service.list(projectId, partnerId));
    }

    @PostMapping
    public ApiResponse<CustomerItemCodeResponse> create(@RequestBody(required = false) CustomerItemCodeRequest request) {
        return ApiResponse.ok(service.create(request));
    }

    @PutMapping("/{codeId}")
    public ApiResponse<CustomerItemCodeResponse> update(@PathVariable("codeId") String codeId,
                                                        @RequestBody(required = false) CustomerItemCodeRequest request) {
        return ApiResponse.ok(service.update(codeId, request));
    }

    @DeleteMapping("/{codeId}")
    public ApiResponse<Void> delete(@PathVariable("codeId") String codeId) {
        service.delete(codeId);
        return ApiResponse.ok(null);
    }

    /** Values from a sheet: what each row would do, or, when it is no dry run, did (docs/architecture/adr/ADR-127-price-sheets.md). */
    @PostMapping("/sheet")
    public ApiResponse<SheetResponse> sheet(@RequestBody(required = false) CustomerItemCodeSheetRequest request) {
        return ApiResponse.ok(sheets.apply(request));
    }
}
