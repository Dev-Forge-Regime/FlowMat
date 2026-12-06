package org.myweb.flowmat.domain.workflow.api;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.workflow.api.dto.request.ProcessExecutorRequest;
import org.myweb.flowmat.domain.workflow.api.dto.response.NodeExecutorDescriptorResponse;
import org.myweb.flowmat.domain.workflow.api.dto.response.ProcessExecutorResponse;
import org.myweb.flowmat.domain.workflow.application.ProcessExecutorService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** Node executors (docs/architecture/adr/ADR-082-node-executor-spi.md). */
@RestController
@RequiredArgsConstructor
public class ProcessExecutorController {
    private final ProcessExecutorService service;

    @GetMapping("/node-executors")
    public ApiResponse<List<NodeExecutorDescriptorResponse>> descriptors() {
        return ApiResponse.ok(service.descriptors());
    }

    @GetMapping("/processes/{processId}/executor")
    public ApiResponse<ProcessExecutorResponse> get(@PathVariable("processId") String processId) {
        return ApiResponse.ok(service.get(processId));
    }

    @PutMapping("/processes/{processId}/executor")
    public ApiResponse<ProcessExecutorResponse> set(@PathVariable("processId") String processId,
        @RequestBody ProcessExecutorRequest request) {
        return ApiResponse.ok(service.set(processId, request));
    }
}
