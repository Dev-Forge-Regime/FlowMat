package org.myweb.flowmat.domain.sales.api;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.api.dto.response.PlanSuggestionResponse;
import org.myweb.flowmat.domain.sales.application.PlanSuggestionService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** What confirmed orders still need made (docs/architecture/adr/ADR-065-order-plan-suggestions.md); read only. */
@RestController
@RequiredArgsConstructor
@RequestMapping("/sales-order-plan-suggestions")
public class PlanSuggestionController {

    private final PlanSuggestionService service;

    @GetMapping
    public ApiResponse<List<PlanSuggestionResponse>> suggest(@RequestParam(value = "projectId", required = false) String projectId,
                                                             @RequestParam(value = "salesOrderId", required = false) String salesOrderId) {
        return ApiResponse.ok(service.suggest(projectId, salesOrderId));
    }
}
