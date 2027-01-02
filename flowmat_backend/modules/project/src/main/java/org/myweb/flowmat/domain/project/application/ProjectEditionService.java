package org.myweb.flowmat.domain.project.application;

import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.project.api.dto.request.ProjectEditionRequest;
import org.myweb.flowmat.domain.project.api.dto.response.ProjectEditionResponse;
import org.myweb.flowmat.domain.project.domain.entity.Project;
import org.myweb.flowmat.domain.project.domain.entity.ProjectEdition;
import org.myweb.flowmat.domain.project.repository.ProjectEditionRepository;
import org.myweb.flowmat.domain.project.repository.ProjectProductMoveRepository;
import org.myweb.flowmat.domain.project.repository.ProjectRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The modules each project turns on (docs/architecture/adr/ADR-059-editions.md): ERP, MES and process flows. Anyone in the project
 * reads them; the owner chooses them. A request that came in through a module the edition leaves out is refused where the project's
 * access is checked.
 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class ProjectEditionService {
    private final ProjectEditionRepository editions;
    private final ProjectRepository projects;
    private final ProjectAccessService access;
    private final EditionGate gate;
    private final ProjectProductMoveRepository moves;
    private final ProductMoveSettings moveSettings;
    private final EntityManager entities;

    public ProjectEditionResponse get(String projectId) {
        access.requireProjectReadAccess(projectId);
        return response(projectId, editions.findById(projectId).orElse(null));
    }

    /** Saves the modules from the version the screen loaded (ADR-059 decision 4). */
    @Transactional
    public ProjectEditionResponse set(String projectId, ProjectEditionRequest request) {
        access.requireProjectOwnerAccess(projectId);
        if (request == null || request.erp() == null || request.mes() == null || request.flow() == null || request.expectedVersion() == null) {
            throw bad("Send erp, mes and flow as true or false, and expectedVersion.");
        }
        if (!request.erp() && !request.mes() && !request.flow()) {
            throw bad("Turn on at least one of ERP, MES and process flows.");
        }
        if (request.mes() && !request.flow()) {
            throw bad("MES runs on process flows; turn process flows on with it.");
        }
        Project project = projects.findById(projectId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        // The project's row, as the time zone does: an edition never saved has none to lock. The edition is first read after it.
        entities.refresh(project, LockModeType.PESSIMISTIC_WRITE);
        ProjectEdition edition = editions.findById(projectId).orElse(null);
        long current = edition == null ? 0 : edition.getVersion();
        if (current != request.expectedVersion()) {
            throw new BusinessException(ErrorCode.CONFLICT, "The edition changed since it was opened; reload it and try again.");
        }
        if (edition == null) {
            edition = new ProjectEdition();
            edition.setProjectId(projectId);
        }
        edition.setErpEnabled(request.erp());
        edition.setMesEnabled(request.mes());
        edition.setFlowEnabled(request.flow());
        edition.setVersion(current + 1);
        edition.setUpdatedBy(access.requireCurrentUserId());
        edition.setUpdatedAt(OffsetDateTime.now().truncatedTo(ChronoUnit.MICROS));
        ProjectEdition saved = editions.saveAndFlush(edition);
        gate.remember(projectId, saved);
        return response(projectId, saved);
    }

    private ProjectEditionResponse response(String projectId, ProjectEdition edition) {
        List<ProjectEditionResponse.Move> moved = moves.findAllByProjectIdAndReturnedAtIsNullOrderByProduct(projectId).stream()
            .map(move -> new ProjectEditionResponse.Move(move.getProduct(), move.getMovedAt(), moveSettings.urlOf(move.getProduct())))
            .toList();
        return edition == null ? new ProjectEditionResponse(projectId, true, true, true, 0, null, null, moved)
            : new ProjectEditionResponse(projectId, edition.isErpEnabled(), edition.isMesEnabled(), edition.isFlowEnabled(),
                edition.getVersion(), edition.getUpdatedBy(), edition.getUpdatedAt(), moved);
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
