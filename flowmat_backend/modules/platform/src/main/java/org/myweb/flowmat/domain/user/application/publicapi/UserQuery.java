package org.myweb.flowmat.domain.user.application.publicapi;

import java.util.Collection;
import java.util.Map;
import java.util.Optional;

/**
 * User reads for other bounded contexts, which use this instead of the user repository
 * (docs/architecture/adr/ADR-012-workflow-access-boundary.md decision 4). Add an operation only when a caller needs it.
 */
public interface UserQuery {

    /** The user with this email as stored. */
    Optional<UserView> findByEmail(String email);

    Optional<UserView> findById(String userId);

    /** Names by user id, read at once; a user who withdrew or is not there has none. */
    Map<String, String> namesOf(Collection<String> userIds);
}
