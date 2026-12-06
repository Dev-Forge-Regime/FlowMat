package org.myweb.flowmat.domain.workflow.api.dto.request;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import org.myweb.flowmat.global.util.ExactJsonNodeDeserializer;
import org.myweb.flowmat.global.util.WholeNumberDeserializer;

/** {@code expectedVersion}: 0 for a node without an executor, else the version last read (ADR-082 decision 4). */
public record ProcessExecutorRequest(String executorId,
    @JsonDeserialize(using = ExactJsonNodeDeserializer.class) JsonNode config,
    @JsonDeserialize(using = WholeNumberDeserializer.class) Integer expectedVersion) {
}
