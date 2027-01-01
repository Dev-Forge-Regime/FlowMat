package org.myweb.flowmat.domain.equipment.application.publicapi;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;

/**
 * When a piece of equipment can next work, for other bounded contexts (docs/architecture/adr/ADR-015-shift-aware-delay.md),
 * which use this instead of the catalog repositories (docs/architecture/adr/ADR-002-module-dependency.md). No access check;
 * callers check it.
 */
public interface EquipmentWorkingTimeQuery {

    /** The longest window availability is worked out for, and the longest downtime. */
    Duration LONGEST_WINDOW = Duration.ofDays(366);

    /**
     * When a delayed step may start on the equipment in [from, to), earliest first and none overlapping: on dates with a
     * calendar its available time (shifts less holidays and downtime, each date with its own calendar version), and the whole
     * of each date without one, which runs around the clock, downtime or not (docs/architecture/adr/ADR-015-shift-aware-delay.md
     * decisions 2 and 4). Empty when the equipment is gone. The caller keeps the window at most {@link #LONGEST_WINDOW} long.
     */
    Optional<List<EquipmentSlot>> workingStretches(String equipmentId, OffsetDateTime from, OffsetDateTime to);
}
