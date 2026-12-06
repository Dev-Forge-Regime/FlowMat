package org.myweb.flowmat.global.outbox;

import jakarta.persistence.Embeddable;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import java.io.Serializable;
import java.time.OffsetDateTime;
import java.util.UUID;
import lombok.AllArgsConstructor;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/** That one consumer has handled one event (ADR-080 decision 3); written in the consumer's own transaction. */
@Entity
@Table(name = "outbox_delivery")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class OutboxDelivery {
    @EmbeddedId
    private Key key;
    private OffsetDateTime deliveredAt;

    @Embeddable
    @Getter
    @NoArgsConstructor
    @AllArgsConstructor
    @EqualsAndHashCode
    public static class Key implements Serializable {
        private UUID eventId;
        private String consumer;
    }
}
