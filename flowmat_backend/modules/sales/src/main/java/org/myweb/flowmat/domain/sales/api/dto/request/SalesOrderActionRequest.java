package org.myweb.flowmat.domain.sales.api.dto.request;

import com.fasterxml.jackson.databind.annotation.JsonDeserialize;

/** Confirming, cancelling, closing or reopening, from the version the screen loaded; a cancel or a close says why (ADR-053, ADR-067). */
public record SalesOrderActionRequest(@JsonDeserialize(using = VersionDeserializer.class) Long expectedVersion, String reason) {
}
