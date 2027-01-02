package org.myweb.flowmat.domain.project.application;

import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.springframework.beans.factory.InjectionPoint;
import org.springframework.beans.factory.config.ConfigurableBeanFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;
import org.springframework.context.annotation.Scope;

/**
 * Gives a class of an ERP module the {@link ProjectAccess} that also refuses writes once the project's ERP has moved, and every other
 * class the plain one (ADR-124 decision 2). Decided by where the class lives, so a new ERP service cannot forget it.
 */
@Configuration
class ProjectAccessConfiguration {

    @Bean
    @Primary
    @Scope(ConfigurableBeanFactory.SCOPE_PROTOTYPE)
    ProjectAccess projectAccess(InjectionPoint into, ProjectAccessService access, ErpWriteGate gate) {
        return ErpModules.has(into.getMember().getDeclaringClass().getName()) ? new ErpProjectAccess(access, gate) : access;
    }
}
