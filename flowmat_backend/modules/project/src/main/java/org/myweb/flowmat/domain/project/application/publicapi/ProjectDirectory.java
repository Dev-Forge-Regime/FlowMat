package org.myweb.flowmat.domain.project.application.publicapi;

import java.util.Optional;

/**
 * Facts about a project for work that runs outside a request, such as an event handler (ADR-080). It checks no access: the
 * caller decides who may see what it does with them.
 */
public interface ProjectDirectory {

    /** The organization the project belongs to; empty for a project that does not exist or was deleted. */
    Optional<String> organizationOf(String projectId);

    /** Whether the project's edition turns the module on (ADR-059); a project without a saved edition has every module on. */
    boolean moduleOn(String projectId, EditionModule module);
}
