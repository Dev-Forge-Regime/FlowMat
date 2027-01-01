package org.myweb.flowmat.domain.billing.repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.billing.domain.entity.SalesWriteOff;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Written under the project's billing lock. */
public interface SalesWriteOffRepository extends JpaRepository<SalesWriteOff, String> {
    List<SalesWriteOff> findAllByProjectId(String projectId);

    List<SalesWriteOff> findAllByProjectIdAndInvoiceId(String projectId, String invoiceId);

    List<SalesWriteOff> findAllByInvoiceIdIn(Collection<String> invoiceIds);

    long countByProjectId(String projectId);

    Optional<SalesWriteOff> findByProjectIdAndRequestId(String projectId, String requestId);

    @Query("select w.projectId from SalesWriteOff w where w.writeOffId = :id")
    Optional<String> projectOf(@Param("id") String writeOffId);
}
