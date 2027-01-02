package org.myweb.flowmat.domain.project.api.dto.response;

import java.time.OffsetDateTime;

/** @param userName null when the user withdrew or is not there */
public record ProjectMemberResponse(
    String projectMemberId,
    String projectId,
    String userId,
    String userName,
    String projectRole,
    String memberStatus,
    OffsetDateTime joinedAt
) {
}
