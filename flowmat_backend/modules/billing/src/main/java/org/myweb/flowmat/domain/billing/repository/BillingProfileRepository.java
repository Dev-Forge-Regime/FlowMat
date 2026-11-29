package org.myweb.flowmat.domain.billing.repository;

import org.myweb.flowmat.domain.billing.domain.entity.BillingProfile;
import org.springframework.data.jpa.repository.JpaRepository;

public interface BillingProfileRepository extends JpaRepository<BillingProfile, String> {
}
