package org.myweb.flowmat.domain.project.application;

import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.project.api.dto.request.ProjectMemberRoleUpdateRequest;
import org.myweb.flowmat.domain.project.api.dto.response.ProjectMemberResponse;
import org.myweb.flowmat.domain.project.domain.entity.ProjectMember;
import org.myweb.flowmat.domain.project.repository.ProjectMemberRepository;
import org.myweb.flowmat.domain.user.application.publicapi.UserQuery;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class ProjectMemberServiceImpl implements ProjectMemberService {

    private static final String ACTIVE_MEMBER = "active";
    private static final String REMOVED_MEMBER = "removed";

    private final ProjectMemberRepository projectMemberRepository;
    private final ProjectAccessService projectAccessService;
    private final UserQuery userQuery;

    @Override
    public List<ProjectMemberResponse> listMembers(String projectId) {
        projectAccessService.requireProjectReadAccess(projectId);
        return responses(projectMemberRepository.findAllByProjectIdAndMemberStatusOrderByCreatedAtAsc(projectId, ACTIVE_MEMBER));
    }

    @Override
    @Transactional
    public ProjectMemberResponse updateMemberRole(String projectMemberId, ProjectMemberRoleUpdateRequest request) {
        ProjectMember member = findActiveMember(projectMemberId);
        projectAccessService.requireProjectOwnerAccess(member.getProjectId());
        if ("owner".equalsIgnoreCase(member.getProjectRole())) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "The owner role cannot be changed here.");
        }
        member.setProjectRole(ProjectInviteServiceImpl.normalizeAssignableRole(request.projectRole()));
        return responses(List.of(projectMemberRepository.save(member))).get(0);
    }

    @Override
    @Transactional
    public void removeMember(String projectMemberId) {
        ProjectMember member = findActiveMember(projectMemberId);
        projectAccessService.requireProjectOwnerAccess(member.getProjectId());
        if ("owner".equalsIgnoreCase(member.getProjectRole())) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "The owner cannot be removed.");
        }
        member.setMemberStatus(REMOVED_MEMBER);
        projectMemberRepository.save(member);
    }

    private ProjectMember findActiveMember(String projectMemberId) {
        return projectMemberRepository.findByProjectMemberIdAndMemberStatus(projectMemberId, ACTIVE_MEMBER)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    }

    private List<ProjectMemberResponse> responses(List<ProjectMember> members) {
        Map<String, String> names = userQuery.namesOf(members.stream().map(ProjectMember::getUserId).toList());
        return members.stream().map(member -> toResponse(member, names.get(member.getUserId()))).toList();
    }

    private static ProjectMemberResponse toResponse(ProjectMember member, String userName) {
        return new ProjectMemberResponse(
            member.getProjectMemberId(),
            member.getProjectId(),
            member.getUserId(),
            userName,
            member.getProjectRole(),
            member.getMemberStatus(),
            member.getJoinedAt()
        );
    }
}
