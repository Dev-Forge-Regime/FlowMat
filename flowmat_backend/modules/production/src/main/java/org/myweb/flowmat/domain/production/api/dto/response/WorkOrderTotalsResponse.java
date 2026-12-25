package org.myweb.flowmat.domain.production.api.dto.response;

/**
 * How many work orders the project has.
 *
 * @param open       neither completed nor cancelled
 * @param inProgress of the open ones, those with a run started
 * @param late       of the open ones, those past their planned end
 */
public record WorkOrderTotalsResponse(long total, long open, long inProgress, long late) {
}
