package org.myweb.flowmat.domain.billing.api.dto.request;

/**
 * The account codes a project's journal export uses (ADR-061 decision 2), sent whole.
 *
 * @param expectedVersion the version the form loaded; 0 before the codes were first saved
 */
public record AccountingProfileRequest(String receivableAccount, String revenueAccount, String outputVatAccount, String purchaseAccount,
                                       String inputVatAccount, String payableAccount, String bankAccount, String cashAccount,
                                       String notesReceivableAccount, String notesPayableAccount, Long expectedVersion,
                                       String badDebtAccount) {
}
