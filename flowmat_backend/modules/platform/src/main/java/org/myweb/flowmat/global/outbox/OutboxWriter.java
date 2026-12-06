package org.myweb.flowmat.global.outbox;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.slf4j.MDC;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Writes an event in the caller's transaction (ADR-080 decision 2): if the change is rolled back, so is the event. Refuses to
 * run without a transaction. The correlation id is the request's id when there is one.
 */
@Component
@RequiredArgsConstructor
public class OutboxWriter {
    private final OutboxEventRepository events;
    private final ObjectMapper mapper;

    @Transactional(propagation = Propagation.MANDATORY)
    public UUID append(String eventType, int schemaVersion, String source, String organizationId, String projectId,
                       String aggregateId, long aggregateVersion, String causationId, Object payload) {
        OutboxEvent event = new OutboxEvent();
        UUID id = UUID.randomUUID();
        OffsetDateTime now = OffsetDateTime.now().truncatedTo(ChronoUnit.MICROS);
        event.setEventId(id);
        event.setEventType(eventType);
        event.setSchemaVersion(schemaVersion);
        event.setSource(source);
        event.setOrganizationId(organizationId);
        event.setProjectId(projectId);
        event.setAggregateId(aggregateId);
        event.setAggregateVersion(aggregateVersion);
        String requestId = MDC.get("requestId");
        event.setCorrelationId(requestId == null || requestId.isBlank() ? id.toString() : requestId);
        event.setCausationId(causationId);
        event.setOccurredAt(now);
        event.setNextAttemptAt(now);
        try {
            event.setPayload(mapper.writeValueAsString(payload));
        } catch (JsonProcessingException e) {
            throw new IllegalArgumentException("The payload of " + eventType + " cannot be written as JSON.", e);
        }
        events.save(event);
        return id;
    }
}
