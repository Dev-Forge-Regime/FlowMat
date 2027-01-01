package org.myweb.flowmat.domain.catalog.application.publicapi;

import java.util.Collection;
import java.util.Map;

/** Items' setup attributes, which equipment changeover rules match on (docs/domain/setup-attributes.md). Callers check access. */
public interface ItemSetupAttributesQuery {

    /** Attributes by item id, for the given items that are live and in the project; empty for an item that has none. */
    Map<String, Map<String, String>> forItems(String projectId, Collection<String> itemIds);
}
