package org.myweb.flowmat.domain.workforce.application;

import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectMemberQuery;
import org.springframework.stereotype.Component;

/**
 * Why someone is off or works other hours on a date is for them and the project's owner: people write illness there, and
 * everyone in the project can read the dates (docs/architecture/adr/ADR-123-day-reasons.md).
 */
@Component
@RequiredArgsConstructor
class DayReasons {
    private final ProjectAccess access;
    private final ProjectMemberQuery members;

    boolean shownToCaller(String projectId, String workerId) {
        String caller = access.requireCurrentUserId();
        return caller.equals(workerId) || caller.equals(members.ownerOf(projectId));
    }
}
