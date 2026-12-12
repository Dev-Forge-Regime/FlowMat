package org.myweb.flowmat.domain.workflow.api;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.charset.StandardCharsets;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.workflow.api.dto.response.WorkflowRevisionResponse;
import org.myweb.flowmat.domain.workflow.api.dto.response.WorkflowRevisionSummaryResponse;
import org.myweb.flowmat.domain.workflow.application.WorkflowDefinitionExportService;
import org.myweb.flowmat.domain.workflow.application.WorkflowRevisionService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.myweb.flowmat.global.util.YamlText;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequiredArgsConstructor
@RequestMapping("/workflows/{workflowId}/revisions")
public class WorkflowRevisionController {

    private final WorkflowRevisionService service;
    private final WorkflowDefinitionExportService definitions;

    @PostMapping
    public ApiResponse<WorkflowRevisionResponse> publish(@PathVariable String workflowId) {
        return ApiResponse.ok(service.publish(workflowId));
    }

    @GetMapping
    public ApiResponse<List<WorkflowRevisionSummaryResponse>> list(@PathVariable String workflowId) {
        return ApiResponse.ok(service.list(workflowId));
    }

    @GetMapping("/{revisionId}")
    public ApiResponse<WorkflowRevisionResponse> get(@PathVariable String workflowId, @PathVariable String revisionId) {
        return ApiResponse.ok(service.get(workflowId, revisionId));
    }

    /** The published definition as a file, with what reproduces it (docs/domain/run-result-export.md). */
    @GetMapping("/{revisionId}/definition")
    public ApiResponse<JsonNode> definition(@PathVariable String workflowId, @PathVariable String revisionId) {
        return ApiResponse.ok(definitions.export(workflowId, revisionId));
    }

    /** The same document as YAML (ADR-079 decision 8). */
    @GetMapping(value = "/{revisionId}/definition", params = "format=yaml", produces = "application/yaml")
    public ResponseEntity<String> definitionYaml(@PathVariable String workflowId, @PathVariable String revisionId) {
        JsonNode document = definitions.export(workflowId, revisionId);
        return ResponseEntity.ok()
            .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                .filename("workflow-revision-" + document.path("reproduction").path("revisionNo").asInt() + ".yaml")
                .build().toString())
            .contentType(new MediaType("application", "yaml", StandardCharsets.UTF_8))
            .body(YamlText.write(document));
    }

    @PostMapping("/{revisionId}/retire")
    public ApiResponse<WorkflowRevisionResponse> retire(@PathVariable String workflowId, @PathVariable String revisionId) {
        return ApiResponse.ok(service.retire(workflowId, revisionId));
    }
}
