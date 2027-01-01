package org.myweb.flowmat.domain.sales.api;

import java.math.BigDecimal;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.api.dto.response.ProjectedStockResponse;
import org.myweb.flowmat.domain.sales.application.ProjectedStockService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** An item's stock over the days ahead (docs/architecture/adr/ADR-114-projected-stock.md); read only. */
@RestController
@RequiredArgsConstructor
public class ProjectedStockController {

    private final ProjectedStockService service;

    @GetMapping("/projected-stock")
    public ApiResponse<ProjectedStockResponse> projected(@RequestParam(value = "projectId", required = false) String projectId,
                                                         @RequestParam(value = "itemId", required = false) String itemId,
                                                         @RequestParam(value = "quantity", required = false) BigDecimal quantity) {
        return ApiResponse.ok(service.projected(projectId, itemId, quantity));
    }
}
