package org.myweb.flowmat.domain.billing.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * A customer with money past due today. {@code lastContact} is the newest that is not cancelled and {@code lastPromise} the newest
 * of those with a promise, null when there is none; {@code promiseBroken} says that promise's day has passed without that much
 * being paid.
 */
public record OverdueCustomerResponse(String partnerId, String partnerName, BigDecimal pastDueAmount, int pastDueInvoices,
                                      LocalDate oldestDueDate, CollectionContactResponse lastContact, CollectionContactResponse lastPromise,
                                      boolean promiseBroken) {
}
