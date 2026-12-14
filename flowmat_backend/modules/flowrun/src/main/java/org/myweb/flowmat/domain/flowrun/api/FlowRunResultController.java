package org.myweb.flowmat.domain.flowrun.api;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.charset.StandardCharsets;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.flowrun.application.FlowRunResultExportService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.myweb.flowmat.global.util.YamlText;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/** A run's result as a file, with what reproduces it (docs/domain/run-result-export.md). */
@RestController
@RequiredArgsConstructor
public class FlowRunResultController {
    static final MediaType YAML = new MediaType("application", "yaml", StandardCharsets.UTF_8);

    private final FlowRunResultExportService service;

    @GetMapping("/flow-runs/{flowRunId}/result")
    public ApiResponse<JsonNode> result(@PathVariable String flowRunId) {
        return ApiResponse.ok(service.export(flowRunId));
    }

    /** The same document as YAML, as a file to save (ADR-079 decision 8). */
    @GetMapping(value = "/flow-runs/{flowRunId}/result", params = "format=yaml", produces = "application/yaml")
    public ResponseEntity<String> resultYaml(@PathVariable String flowRunId) {
        String yaml = YamlText.write(service.export(flowRunId));
        return ResponseEntity.ok()
            .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                .filename("flow-run-" + flowRunId + ".yaml").build().toString())
            .contentType(YAML)
            .body(yaml);
    }
}
