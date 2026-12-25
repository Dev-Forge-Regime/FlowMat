package org.myweb.flowmat.domain.workflow.editor.api.dto.response;

import com.fasterxml.jackson.annotation.JsonAnyGetter;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.List;
import java.util.Map;

/**
 * The drawing layer. The CAD fields are left out when the document has none, so a document without them reads as it did before
 * they existed; {@code extra} holds fields a client sent that this server does not know, written back beside the others.
 */
public record EditorDocumentResponse(
    int schemaVersion,
    JsonNode camera,
    int nextElementSeq,
    int version,
    long versionNonce,
    List<EditorElementResponse> elements,
    @JsonInclude(JsonInclude.Include.NON_NULL) String units,
    @JsonInclude(JsonInclude.Include.NON_NULL) Double drawingScale,
    @JsonInclude(JsonInclude.Include.NON_NULL) JsonNode layers,
    @JsonInclude(JsonInclude.Include.NON_NULL) JsonNode blocks,
    @JsonInclude(JsonInclude.Include.NON_NULL) JsonNode layouts,
    @Schema(hidden = true) @JsonAnyGetter Map<String, JsonNode> extra
) {
    public EditorDocumentResponse(int schemaVersion, JsonNode camera, int nextElementSeq, int version, long versionNonce,
                                  List<EditorElementResponse> elements) {
        this(schemaVersion, camera, nextElementSeq, version, versionNonce, elements, null, null, null, null, null, Map.of());
    }
}
