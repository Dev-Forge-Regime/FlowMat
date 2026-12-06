package org.myweb.flowmat.global.outbox;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.OffsetDateTime;
import java.util.UUID;

/** The envelope a handler receives (ADR-079 decision 9, ADR-080 decision 1). */
public record OutboxMessage(UUID eventId, String eventType, int schemaVersion, String source, String organizationId,
                            String projectId, String aggregateId, long aggregateVersion, String correlationId,
                            String causationId, OffsetDateTime occurredAt, JsonNode payload) {
}
