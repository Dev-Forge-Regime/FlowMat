package org.myweb.flowmat.domain.billing.api.dto.response;

import java.time.OffsetDateTime;

/** The account codes a project's journal export uses (ADR-061); version 0 with no one named is the defaults, never saved. */
public record AccountingProfileResponse(String projectId, String receivableAccount, String revenueAccount, String outputVatAccount,
                                        String purchaseAccount, String inputVatAccount, String payableAccount, String bankAccount,
                                        String cashAccount, String notesReceivableAccount, String notesPayableAccount, long version,
                                        String updatedBy, OffsetDateTime updatedAt, String badDebtAccount) {
}
