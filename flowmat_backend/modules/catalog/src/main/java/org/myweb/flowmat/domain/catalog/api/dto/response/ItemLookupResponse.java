package org.myweb.flowmat.domain.catalog.api.dto.response;

/** What names an item; {@code deleted} is true when it has been deleted since. */
public record ItemLookupResponse(String itemId, String itemCode, String itemName, boolean deleted) {
}
