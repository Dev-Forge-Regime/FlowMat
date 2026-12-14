package org.myweb.flowmat.domain.workflow.application.publicapi.executor;

import java.util.regex.Pattern;

/**
 * What an executor is (ADR-082 decision 2). {@code id} and {@code version} are pinned in a published revision;
 * {@code timeoutSeconds} is the longest one call may take and {@code sideEffects} decides what the host does when it
 * does not learn the result.
 */
public record ExecutorDescriptor(String id, String version, Kind kind, SideEffects sideEffects, int timeoutSeconds,
    String title) {
    private static final Pattern ID = Pattern.compile("[a-z][a-z0-9]*(\\.[a-z][a-z0-9-]*)+");
    private static final Pattern VERSION = Pattern.compile("\\d{1,4}\\.\\d{1,4}\\.\\d{1,4}");

    public ExecutorDescriptor {
        if (id == null || id.length() > 100 || !ID.matcher(id).matches()) {
            throw new IllegalArgumentException("Executor id must be dotted lower-case words: " + id);
        }
        if (version == null || !VERSION.matcher(version).matches()) {
            throw new IllegalArgumentException("Executor version must be major.minor.patch: " + version);
        }
        if (kind == null || sideEffects == null || timeoutSeconds < 1 || timeoutSeconds > 604_800) {
            throw new IllegalArgumentException("Executor " + id + " needs a kind, side effects and a timeout of 1 s to 7 days.");
        }
    }

    /** ADR-079 decision 7. Built-in executors, and webhook.post (HTTP, ADR-084); manual steps run through their own path. */
    public enum Kind { BUILTIN, MANUAL, HTTP, DEVICE }

    /**
     * NONE: running it again changes nothing outside FlowMat, so a call the host lost is safe to run again.
     * EXTERNAL: it may change another system, so a lost call is of unknown outcome and is never sent again blindly.
     */
    public enum SideEffects { NONE, EXTERNAL }
}
