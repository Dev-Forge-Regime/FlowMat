package org.myweb.flowmat.domain.billing.repository;

import org.myweb.flowmat.domain.billing.domain.entity.AccountingProfile;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AccountingProfileRepository extends JpaRepository<AccountingProfile, String> {
}
