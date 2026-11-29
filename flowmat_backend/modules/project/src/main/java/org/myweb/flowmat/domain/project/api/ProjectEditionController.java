package org.myweb.flowmat.domain.project.api;

import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.project.api.dto.request.ProjectEditionRequest;
import org.myweb.flowmat.domain.project.api.dto.response.ProjectEditionResponse;
import org.myweb.flowmat.domain.project.application.ProjectEditionService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** The modules a project turns on (docs/architecture/adr/ADR-059-editions.md). */
@RestController
@RequiredArgsConstructor
@RequestMapping("/projects/{projectId}/edition")
public class ProjectEditionController {
    private final ProjectEditionService editions;

    @GetMapping
    public ApiResponse<ProjectEditionResponse> get(@PathVariable("projectId") String projectId) {
        return ApiResponse.ok(editions.get(projectId));
    }

    @PutMapping
    public ApiResponse<ProjectEditionResponse> set(@PathVariable("projectId") String projectId,
                                                   @RequestBody(required = false) ProjectEditionRequest request) {
        return ApiResponse.ok(editions.set(projectId, request));
    }
}
