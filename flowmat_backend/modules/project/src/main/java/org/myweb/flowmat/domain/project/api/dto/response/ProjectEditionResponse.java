package org.myweb.flowmat.domain.project.api.dto.response;

import java.time.OffsetDateTime;
import java.util.List;

/**
 * The modules a project turns on (ADR-059); version 0 with no one named is the everything-on edition nobody chose yet. {@code moves}
 * are the products that have moved to a service of their own, so what FlowMat still shows of them is old (ADR-124).
 */
public record ProjectEditionResponse(String projectId, boolean erp, boolean mes, boolean flow, long version, String updatedBy,
                                     OffsetDateTime updatedAt, List<Move> moves) {

    /** {@code product} is erp, mes or crm; {@code url} is where it is now, empty when the server was not told. */
    public record Move(String product, OffsetDateTime movedAt, String url) {
    }
}
