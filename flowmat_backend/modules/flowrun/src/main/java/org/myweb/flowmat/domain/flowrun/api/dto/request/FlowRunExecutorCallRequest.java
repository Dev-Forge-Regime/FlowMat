package org.myweb.flowmat.domain.flowrun.api.dto.request;

/** {@code requestId}: a UUID the caller makes once per intended call and sends again on a resend (ADR-082 decision 3). */
public record FlowRunExecutorCallRequest(String requestId) {
}
