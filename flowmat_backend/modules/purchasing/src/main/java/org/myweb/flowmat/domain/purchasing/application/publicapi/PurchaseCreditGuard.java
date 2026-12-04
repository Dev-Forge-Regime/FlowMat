package org.myweb.flowmat.domain.purchasing.application.publicapi;

import java.math.BigDecimal;

/**
 * Asked before a return credit is changed or withdrawn (PO52), by a module that has used it, such as billing's offset payments
 * (docs/architecture/adr/ADR-068-return-credit-offset.md decision 4). It refuses (409) a change that would leave less than it
 * used. It implements this, so purchasing does not depend on it.
 */
public interface PurchaseCreditGuard {

    /** @param amount the credit after the change; null when it is withdrawn */
    void checkChange(String projectId, String returnId, BigDecimal amount);
}
