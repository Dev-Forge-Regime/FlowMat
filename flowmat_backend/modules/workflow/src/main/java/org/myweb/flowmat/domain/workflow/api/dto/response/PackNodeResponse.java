package org.myweb.flowmat.domain.workflow.api.dto.response;

import java.util.List;

/** The node made from a pack's node type, with its ports and executor (ADR-083 decision 4). */
public record PackNodeResponse(ProcessResponse process, List<ProcessIoResponse> ports, ProcessExecutorResponse executor,
    String packId, String packVersion, String nodeTypeId) {
}
