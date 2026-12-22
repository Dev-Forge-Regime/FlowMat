package org.myweb.flowmat.domain.workflow.editor.api.dto.request;

import com.fasterxml.jackson.annotation.JsonAnySetter;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.Map;

/** One element. Fields this server does not know are kept in {@code extra} and given back. */
@JsonIgnoreProperties({"version", "versionNonce"})
public record EditorElementRequest(
    @NotBlank String id,
    @NotBlank String type,
    @NotNull Double x,
    @NotNull Double y,
    @NotNull Double width,
    @NotNull Double height,
    Double rotation,
    Double opacity,
    String parentId,
    Boolean locked,
    Boolean hidden,
    Integer order,
    JsonNode geometry,
    JsonNode style,
    @Schema(type = "string") JsonNode layerId,
    JsonNode byLayer,
    @Schema(hidden = true) @JsonAnySetter Map<String, JsonNode> extra
) {
    public EditorElementRequest(String id, String type, Double x, Double y, Double width, Double height, Double rotation,
                                Double opacity, String parentId, Boolean locked, Boolean hidden, Integer order, JsonNode geometry,
                                JsonNode style) {
        this(id, type, x, y, width, height, rotation, opacity, parentId, locked, hidden, order, geometry, style, null, null, null);
    }
}
