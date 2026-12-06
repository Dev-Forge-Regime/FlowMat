package org.myweb.flowmat.domain.flowrun.api;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.flowrun.api.dto.request.FlowRunExecutorCallRequest;
import org.myweb.flowmat.domain.flowrun.api.dto.response.FlowRunExecutorCallResponse;
import org.myweb.flowmat.domain.flowrun.application.FlowRunExecutorService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** A step run by its node's executor (docs/architecture/adr/ADR-082-node-executor-spi.md). */
@RestController
@RequiredArgsConstructor
@RequestMapping("/flow-runs/{flowRunId}/steps/{stepId}/executor-calls")
public class FlowRunExecutorController {
    private final FlowRunExecutorService service;

    @PostMapping
    public ApiResponse<FlowRunExecutorCallResponse> execute(@PathVariable String flowRunId, @PathVariable String stepId,
        @RequestBody FlowRunExecutorCallRequest request) {
        return ApiResponse.ok(service.execute(flowRunId, stepId, request == null ? null : request.requestId()));
    }

    @GetMapping
    public ApiResponse<List<FlowRunExecutorCallResponse>> list(@PathVariable String flowRunId, @PathVariable String stepId) {
        return ApiResponse.ok(service.list(flowRunId, stepId));
    }

    @PostMapping("/{callId}/cancel")
    public ApiResponse<FlowRunExecutorCallResponse> cancel(@PathVariable String flowRunId, @PathVariable String stepId,
        @PathVariable String callId) {
        return ApiResponse.ok(service.cancel(flowRunId, stepId, callId));
    }
}
