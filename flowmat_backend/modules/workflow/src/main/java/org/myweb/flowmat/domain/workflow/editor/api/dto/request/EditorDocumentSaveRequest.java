package org.myweb.flowmat.domain.workflow.editor.api.dto.request;

import com.fasterxml.jackson.annotation.JsonAnySetter;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.List;
import java.util.Map;

/**
 * The whole drawing layer. {@code schemaVersion} may be 1 to 7; the server works out the version to store from the content.
 * {@code layouts} left out keeps the stored ones, so that a screen that does not know them does not lose them; an empty
 * list removes them and is kept as an empty list.
 * Fields this server does not know are kept in {@code extra} and given back; what a response adds, and the editor's selection,
 * are not kept.
 */
@JsonIgnoreProperties({"version", "versionNonce", "selectedIds"})
public record EditorDocumentSaveRequest(
    @NotNull Integer expectedVersion,
    Integer schemaVersion,
    JsonNode camera,
    Integer nextElementSeq,
    @NotNull List<@Valid EditorElementRequest> elements,
    @Schema(type = "string", allowableValues = {"mm", "cm", "m", "in", "ft"}) JsonNode units,
    @Schema(implementation = Double.class) JsonNode drawingScale,
    JsonNode layers,
    JsonNode blocks,
    JsonNode layouts,
    @Schema(hidden = true) @JsonAnySetter Map<String, JsonNode> extra
) {
    public EditorDocumentSaveRequest(
        Integer expectedVersion,
        Integer schemaVersion,
        JsonNode camera,
        Integer nextElementSeq,
        List<EditorElementRequest> elements
    ) {
        this(expectedVersion, schemaVersion, camera, nextElementSeq, elements, null, null, null, null, null, null);
    }

    public EditorDocumentSaveRequest(
        Integer schemaVersion,
        JsonNode camera,
        Integer nextElementSeq,
        List<EditorElementRequest> elements
    ) {
        this(null, schemaVersion, camera, nextElementSeq, elements);
    }
}
