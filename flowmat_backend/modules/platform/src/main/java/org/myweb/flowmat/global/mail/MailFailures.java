package org.myweb.flowmat.global.mail;

import java.util.ArrayList;
import java.util.List;

/** Names a mail failure by its exception types, outermost first, without messages (they can echo settings). */
final class MailFailures {

    private MailFailures() {
    }

    static String describe(Throwable failure) {
        List<String> names = new ArrayList<>();
        for (Throwable t = failure; t != null && names.size() < 4; t = t.getCause() == t ? null : t.getCause()) {
            String name = t.getClass().getSimpleName();
            if (!names.contains(name)) {
                names.add(name);
            }
        }
        return String.join(" < ", names);
    }
}
