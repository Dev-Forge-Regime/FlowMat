package org.myweb.flowmat.domain.project.api.dto.request;

/**
 * The modules a project is to turn on (ADR-059 decision 4): at least one, and MES with process flows.
 *
 * @param expectedVersion the version the screen loaded; 0 before the edition was first chosen
 */
public record ProjectEditionRequest(Boolean erp, Boolean mes, Boolean flow, Long expectedVersion) {
}
