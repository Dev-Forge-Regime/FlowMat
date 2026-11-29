package org.myweb.flowmat.domain.sales.api.dto.request;

import com.fasterxml.jackson.databind.annotation.JsonDeserialize;

/** Confirming or cancelling, from the version the screen loaded; a cancel says why (ADR-053 decision 4). */
public record SalesOrderActionRequest(@JsonDeserialize(using = VersionDeserializer.class) Long expectedVersion, String reason) {
}
