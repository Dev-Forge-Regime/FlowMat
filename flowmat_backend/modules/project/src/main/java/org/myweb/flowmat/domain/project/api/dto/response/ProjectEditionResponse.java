package org.myweb.flowmat.domain.project.api.dto.response;

import java.time.OffsetDateTime;

/** The modules a project turns on (ADR-059); version 0 with no one named is the everything-on edition nobody chose yet. */
public record ProjectEditionResponse(String projectId, boolean erp, boolean mes, boolean flow, long version, String updatedBy,
                                     OffsetDateTime updatedAt) {
}
