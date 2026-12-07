package org.myweb.flowmat.domain.workflow.api;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.workflow.api.dto.request.PackNodeCreateRequest;
import org.myweb.flowmat.domain.workflow.api.dto.response.DomainPackResponse;
import org.myweb.flowmat.domain.workflow.api.dto.response.PackNodeResponse;
import org.myweb.flowmat.domain.workflow.application.pack.DomainPackService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** Domain packs (docs/architecture/adr/ADR-083-domain-pack-format.md). */
@RestController
@RequiredArgsConstructor
public class DomainPackController {
    private final DomainPackService service;

    @GetMapping("/domain-packs")
    public ApiResponse<List<DomainPackResponse>> list() {
        return ApiResponse.ok(service.list());
    }

    @PostMapping("/workflows/{workflowId}/pack-nodes")
    public ApiResponse<PackNodeResponse> addNode(@PathVariable String workflowId, @RequestBody PackNodeCreateRequest request) {
        return ApiResponse.ok(service.addNode(workflowId, request));
    }
}
