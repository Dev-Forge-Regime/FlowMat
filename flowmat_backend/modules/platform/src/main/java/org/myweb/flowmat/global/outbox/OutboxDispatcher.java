package org.myweb.flowmat.global.outbox;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Delivers outbox events to their handlers (ADR-080 decisions 3-5): each due event, oldest first and in order within its
 * aggregate, goes to every handler of its type that has not had it, each in a transaction of its own with its delivery record.
 * A failure waits 30 s × 2^(attempt−1), at most an hour; the fifth leaves the event failed until {@link #retry}.
 */
@Slf4j
@Component
public class OutboxDispatcher {
    static final int MAX_ATTEMPTS = 5;
    private static final int BATCH = 50;
    private static final Duration FIRST_WAIT = Duration.ofSeconds(30);
    private static final Duration LONGEST_WAIT = Duration.ofHours(1);

    private final OutboxEventRepository events;
    private final OutboxDeliveryRepository deliveries;
    private final Map<String, List<OutboxHandler>> handlers;
    private final ObjectMapper mapper;
    private final TransactionTemplate outer;
    private final TransactionTemplate own;

    public OutboxDispatcher(OutboxEventRepository events, OutboxDeliveryRepository deliveries, List<OutboxHandler> handlers,
                            ObjectMapper mapper, PlatformTransactionManager transactions) {
        this.events = events;
        this.deliveries = deliveries;
        this.handlers = handlers.stream().collect(Collectors.groupingBy(OutboxHandler::eventType));
        this.mapper = mapper;
        this.outer = new TransactionTemplate(transactions);
        this.own = new TransactionTemplate(transactions);
        this.own.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    @Scheduled(fixedDelayString = "${app.outbox.dispatch-interval:PT5S}", initialDelayString = "${app.outbox.dispatch-interval:PT5S}")
    public void sweep() {
        try {
            dispatchDue();
        } catch (RuntimeException e) {
            log.warn("Outbox dispatch failed", e);
        }
    }

    /** Delivers what is due now; how many events were finished (delivered or given up). */
    public int dispatchDue() {
        Integer done = outer.execute(status -> {
            OffsetDateTime now = now();
            int finished = 0;
            for (OutboxEvent event : events.lockDue(now, BATCH)) {
                if (events.earlierOpen(event.getAggregateId(), event.getAggregateVersion())) {
                    continue;
                }
                if (deliver(event, now)) {
                    finished++;
                }
            }
            return finished;
        });
        return done == null ? 0 : done;
    }

    /** Puts a failed event back to be delivered now; consumers that already had it do not get it again. */
    public void retry(UUID eventId) {
        outer.executeWithoutResult(status -> events.findById(eventId).ifPresent(event -> {
            if (OutboxEvent.FAILED.equals(event.getStatus())) {
                event.setStatus(OutboxEvent.PENDING);
                event.setAttempts(0);
                event.setNextAttemptAt(now());
                events.save(event);
            }
        }));
    }

    private boolean deliver(OutboxEvent event, OffsetDateTime now) {
        String error = null;
        List<OutboxHandler> receivers = handlers.getOrDefault(event.getEventType(), List.of());
        OutboxMessage message = null;
        for (OutboxHandler handler : receivers) {
            OutboxDelivery.Key key = new OutboxDelivery.Key(event.getEventId(), handler.consumer());
            if (deliveries.existsById(key)) {
                continue;
            }
            try {
                if (!handler.reads(event.getSchemaVersion())) {
                    throw new IllegalStateException(handler.consumer() + " does not read " + event.getEventType() + " v"
                        + event.getSchemaVersion());
                }
                OutboxMessage received = message == null ? message = message(event) : message;
                own.executeWithoutResult(status -> {
                    handler.handle(received);
                    deliveries.save(new OutboxDelivery(key, now()));
                });
            } catch (RuntimeException e) {
                error = handler.consumer() + ": " + e.getMessage();
                log.warn("Outbox event {} ({}) failed in {}", event.getEventId(), event.getEventType(), handler.consumer(), e);
            }
        }
        if (error == null) {
            event.setStatus(OutboxEvent.DELIVERED);
            event.setDeliveredAt(now);
            event.setLastError(null);
            events.save(event);
            return true;
        }
        int attempts = event.getAttempts() + 1;
        event.setAttempts(attempts);
        event.setLastError(error.length() > 1000 ? error.substring(0, 1000) : error);
        if (attempts >= MAX_ATTEMPTS) {
            event.setStatus(OutboxEvent.FAILED);
            events.save(event);
            return true;
        }
        Duration wait = FIRST_WAIT.multipliedBy(1L << (attempts - 1));
        event.setNextAttemptAt(now.plus(wait.compareTo(LONGEST_WAIT) > 0 ? LONGEST_WAIT : wait));
        events.save(event);
        return false;
    }

    private OutboxMessage message(OutboxEvent event) {
        try {
            return new OutboxMessage(event.getEventId(), event.getEventType(), event.getSchemaVersion(), event.getSource(),
                event.getOrganizationId(), event.getProjectId(), event.getAggregateId(), event.getAggregateVersion(),
                event.getCorrelationId(), event.getCausationId(), event.getOccurredAt(), mapper.readTree(event.getPayload()));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("The payload of event " + event.getEventId() + " is not JSON.", e);
        }
    }

    private static OffsetDateTime now() {
        return OffsetDateTime.now().truncatedTo(ChronoUnit.MICROS);
    }
}
