package org.myweb.flowmat.domain.partner.api.dto.request;

import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import java.math.BigDecimal;

/**
 * A partner, sent whole (docs/architecture/adr/ADR-051-partner.md).
 *
 * @param projectId        only when adding
 * @param customer         a customer of the project; with supplier, at least one is true
 * @param supplier         a supplier of the project
 * @param businessNumber   ten digits, with or without hyphens; empty when there is none
 * @param paymentTermsDays whole days from an invoice to its payment, 0-365; empty when not agreed
 * @param creditLimit      the most a customer may owe, whole won from 0; empty for no limit (ADR-071)
 * @param active           only when changing; a new partner is active
 * @param expectedVersion  only when changing: the version the editor loaded
 */
public record PartnerRequest(String projectId, String partnerCode, String partnerName, Boolean customer, Boolean supplier,
                             String businessNumber, String representative, String contactName, String phone, String email,
                             String address, BigDecimal paymentTermsDays, BigDecimal creditLimit, String note, Boolean active,
                             @JsonDeserialize(using = VersionDeserializer.class) Long expectedVersion) {
}
