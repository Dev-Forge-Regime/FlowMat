package org.myweb.flowmat.domain.workflow.editor.api.dto.response;

import com.fasterxml.jackson.annotation.JsonAnyGetter;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.Map;

public record EditorElementResponse(
    String id,
    String type,
    double x,
    double y,
    double width,
    double height,
    double rotation,
    double opacity,
    String parentId,
    boolean locked,
    boolean hidden,
    int order,
    JsonNode geometry,
    JsonNode style,
    int version,
    long versionNonce,
    @JsonInclude(JsonInclude.Include.NON_NULL) String layerId,
    @JsonInclude(JsonInclude.Include.NON_NULL) JsonNode byLayer,
    @Schema(hidden = true) @JsonAnyGetter Map<String, JsonNode> extra
) {
}
