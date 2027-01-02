package org.myweb.flowmat.domain.billing.api.dto.request;

import java.math.BigDecimal;
import java.time.LocalDate;

/** {@code promisedAmount} left empty with a {@code promisedOn} is all that is past due. */
public record CollectionContactRequest(String projectId, String partnerId, LocalDate contactedOn, String method, String note,
                                       LocalDate promisedOn, BigDecimal promisedAmount, String requestId) {
}
