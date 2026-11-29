package org.myweb.flowmat.domain.project.application;

import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.project.application.publicapi.EditionModule;
import org.myweb.flowmat.domain.project.domain.entity.ProjectEdition;
import org.myweb.flowmat.domain.project.repository.ProjectEditionRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.web.EntryContext;
import org.springframework.stereotype.Component;

/** Keeps a request to the modules its project's edition turns on (docs/architecture/adr/ADR-059-editions.md decision 3). */
@Component
@RequiredArgsConstructor
class EditionGate {
    private static final String REMEMBERED = EditionGate.class.getName() + ".";

    private final ProjectEditionRepository editions;

    /**
     * Refuses when the current request came in through a module the project's edition leaves out (ADR-059 decision 3). Outside a
     * request, or through a context that is always on, there is nothing to check. The edition is read once per request.
     */
    void requireEntryModule(String projectId) {
        EditionModule module = EntryContext.current().flatMap(EditionModule::of).orElse(null);
        if (module == null) {
            return;
        }
        Object remembered = EntryContext.remembered(REMEMBERED + projectId).orElse(null);
        ProjectEdition edition;
        if (remembered instanceof ProjectEdition kept) {
            edition = kept;
        } else if (remembered != null) {
            edition = null;
        } else {
            edition = editions.findById(projectId).orElse(null);
            EntryContext.remember(REMEMBERED + projectId, edition == null ? Boolean.TRUE : edition);
        }
        if (edition != null && !on(edition, module)) {
            throw new BusinessException(ErrorCode.FORBIDDEN, "This project's edition leaves out " + module.label()
                + "; the project owner can turn it on in the project settings.");
        }
    }

    private static boolean on(ProjectEdition edition, EditionModule module) {
        return switch (module) {
            case ERP -> edition.isErpEnabled();
            case MES -> edition.isMesEnabled();
            case FLOW -> edition.isFlowEnabled();
        };
    }

    /** The edition just saved, for the rest of the request. */
    void remember(String projectId, ProjectEdition edition) {
        EntryContext.remember(REMEMBERED + projectId, edition);
    }
}
