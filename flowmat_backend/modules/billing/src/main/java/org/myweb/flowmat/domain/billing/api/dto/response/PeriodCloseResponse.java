package org.myweb.flowmat.domain.billing.api.dto.response;

import java.time.OffsetDateTime;
import java.util.List;

/**
 * Which months are closed (ADR-102). closedThrough and latestClosable are like 2041-09; closedThrough is null when none is
 * closed, and latestClosable is the last month that has ended. canManage is true for the project's owner.
 */
public record PeriodCloseResponse(String closedThrough, String latestClosable, boolean canManage, List<Event> history) {

    /** One closing or reopening, the newest first; closedThrough is where it left the boundary. */
    public record Event(String action, String closedThrough, String reason, String actedBy, OffsetDateTime actedAt) {
    }
}
