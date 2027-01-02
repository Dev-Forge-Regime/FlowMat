package org.myweb.flowmat.domain.workflow.editor.api.dto.response;

import java.time.OffsetDateTime;

public record DrawingImageResponse(
    String imageId,
    String fileName,
    String contentType,
    long sizeBytes,
    String sha256,
    String createdBy,
    OffsetDateTime createdAt
) {
}
