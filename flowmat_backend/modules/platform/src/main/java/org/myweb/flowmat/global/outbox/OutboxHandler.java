package org.myweb.flowmat.global.outbox;

/**
 * Receives events of one type (ADR-080 decision 3). {@link #handle} runs in its own transaction together with the record that
 * this consumer has the event, so an event handled twice changes nothing the second time. Throw to have it tried again later.
 */
public interface OutboxHandler {

    /** A name unique among consumers, kept with each delivery; do not change it once events were delivered under it. */
    String consumer();

    /** The event type it receives, such as erp.sales.order.confirmed. */
    String eventType();

    /** The schema versions it understands; an event of another version fails and waits for a handler that reads it. */
    default boolean reads(int schemaVersion) {
        return schemaVersion == 1;
    }

    void handle(OutboxMessage message);
}
