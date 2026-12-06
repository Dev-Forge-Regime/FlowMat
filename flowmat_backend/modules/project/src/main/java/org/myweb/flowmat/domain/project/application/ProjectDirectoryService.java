package org.myweb.flowmat.domain.project.application;

import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.project.application.publicapi.EditionModule;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectDirectory;
import org.myweb.flowmat.domain.project.domain.entity.Project;
import org.myweb.flowmat.domain.project.repository.ProjectEditionRepository;
import org.myweb.flowmat.domain.project.repository.ProjectRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class ProjectDirectoryService implements ProjectDirectory {
    private final ProjectRepository projects;
    private final ProjectEditionRepository editions;

    @Override
    public Optional<String> organizationOf(String projectId) {
        return projects.findByProjectIdAndDeletedYn(projectId, "N").map(Project::getOrganizationId);
    }

    @Override
    public boolean moduleOn(String projectId, EditionModule module) {
        return editions.findById(projectId).map(edition -> switch (module) {
            case ERP -> edition.isErpEnabled();
            case MES -> edition.isMesEnabled();
            case FLOW -> edition.isFlowEnabled();
        }).orElse(true);
    }
}
