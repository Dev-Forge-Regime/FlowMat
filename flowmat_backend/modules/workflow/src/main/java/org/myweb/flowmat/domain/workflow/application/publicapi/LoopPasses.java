package org.myweb.flowmat.domain.workflow.application.publicapi;

import com.fasterxml.jackson.databind.JsonNode;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;

/**
 * How many steps a process on a loop may have in one run (docs/architecture/adr/ADR-045-closed-loops.md decision 3). A
 * revision with a loop is published with the server's limit in its {@code loopPasses}, and its runs and plans use that one
 * (docs/architecture/adr/ADR-086-executor-flow-loops.md decision 5).
 */
public final class LoopPasses {
    /** The limit a revision with a loop is published with. */
    public static final int CURRENT = 10;
    /** What revisions published before ADR-086 ran with; stays 10 whatever {@link #CURRENT} becomes. */
    private static final int BEFORE_PINNING = 10;

    private LoopPasses() {
    }

    /** The limit the snapshot's runs and plans use; 409 when it is there but not a positive integer. */
    public static int of(JsonNode snapshot) {
        JsonNode passes = snapshot.path("loopPasses");
        if (passes.isMissingNode() || passes.isNull()) return BEFORE_PINNING;
        if (!passes.isIntegralNumber() || !passes.canConvertToInt() || passes.intValue() < 1) {
            throw new BusinessException(ErrorCode.CONFLICT, "Published revision has an invalid loopPasses.");
        }
        return passes.intValue();
    }
}
