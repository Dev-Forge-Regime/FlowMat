package org.myweb.flowmat.domain.workflow.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.workflow.api.dto.response.WorkflowRevisionResponse;
import org.springframework.stereotype.Service;

/**
 * A published revision's definition as a file (docs/domain/run-result-export.md "정의 출력", ADR-079 decision 8): the
 * revision's snapshot as it was published, with what reproduces it (revision, pack and executor versions, when the file
 * was made). Read access only; the JSON and YAML forms are the same document.
 */
@Service
@RequiredArgsConstructor
public class WorkflowDefinitionExportService {
    static final String FORMAT = "flowmat.workflow-definition";
    static final int FORMAT_VERSION = 1;

    private final WorkflowRevisionService revisions;
    private final ObjectMapper mapper;

    public JsonNode export(String workflowId, String revisionId) {
        WorkflowRevisionResponse revision = revisions.get(workflowId, revisionId);
        JsonNode snapshot = revision.snapshot() == null ? mapper.createObjectNode() : revision.snapshot();

        ObjectNode root = mapper.createObjectNode();
        root.put("format", FORMAT);
        root.put("formatVersion", FORMAT_VERSION);
        root.put("generatedAt", OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS).toString());
        ObjectNode reproduction = root.putObject("reproduction");
        reproduction.put("workflowId", revision.workflowId());
        reproduction.put("workflowRevisionId", revision.workflowRevisionId());
        reproduction.put("revisionNo", revision.revisionNo());
        reproduction.put("schemaVersion", revision.schemaVersion());
        reproduction.put("publishedAt", revision.publishedAt() == null ? null
            : revision.publishedAt().withOffsetSameInstant(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS).toString());
        ArrayNode packs = reproduction.putArray("domainPacks");
        for (JsonNode pack : snapshot.path("domainPacks")) {
            packs.addObject().put("packId", pack.path("packId").asText()).put("version", pack.path("version").asText());
        }
        ArrayNode executors = reproduction.putArray("executors");
        for (JsonNode pin : snapshot.path("nodeExecutors")) {
            executors.addObject().put("processId", pin.path("processId").asText())
                .put("executorId", pin.path("executorId").asText())
                .put("executorVersion", pin.path("executorVersion").asText());
        }
        root.put("status", revision.status());
        root.set("definition", snapshot);
        return root;
    }
}
