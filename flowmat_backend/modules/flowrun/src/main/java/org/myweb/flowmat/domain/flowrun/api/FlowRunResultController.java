package org.myweb.flowmat.domain.flowrun.api;

import com.fasterxml.jackson.databind.JsonNode;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.flowrun.application.FlowRunResultExportService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/** A run's result as a file, with what reproduces it (docs/domain/run-result-export.md). */
@RestController
@RequiredArgsConstructor
public class FlowRunResultController {
    private final FlowRunResultExportService service;

    @GetMapping("/flow-runs/{flowRunId}/result")
    public ApiResponse<JsonNode> result(@PathVariable String flowRunId) {
        return ApiResponse.ok(service.export(flowRunId));
    }
}
