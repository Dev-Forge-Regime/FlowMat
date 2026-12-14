package org.myweb.flowmat.domain.connector.application.publicapi;

import com.fasterxml.jackson.databind.JsonNode;

/** Explicit, single HTTP dispatch. The caller owns authorization and durable attempt claiming. */
public interface ConnectorHttpGateway {
    ConnectorHttpOutcome execute(ConnectorProfileOperation operation, JsonNode requestBody);

    /**
     * As {@link #execute(ConnectorProfileOperation, JsonNode)}, with an {@code Idempotency-Key} header so that the other
     * system can tell a resend from a new request (docs/architecture/adr/ADR-084-webhook-executor.md decision 7). The key
     * is 1 to 128 of {@code A-Z a-z 0-9 . _ : -}; anything else is refused before sending.
     */
    default ConnectorHttpOutcome execute(ConnectorProfileOperation operation, JsonNode requestBody, String idempotencyKey) {
        throw new UnsupportedOperationException("This gateway cannot send an idempotency key.");
    }

    /** Whether the deployment lets connector HTTP calls out at all ({@code flowmat.connector.enabled}). */
    default boolean enabled() {
        return true;
    }
}
