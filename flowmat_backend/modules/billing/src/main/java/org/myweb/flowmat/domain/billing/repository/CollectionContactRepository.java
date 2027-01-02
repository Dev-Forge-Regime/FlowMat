package org.myweb.flowmat.domain.billing.repository;

import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.billing.domain.entity.CollectionContact;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CollectionContactRepository extends JpaRepository<CollectionContact, String> {

    /** Newest first. */
    @Query("select c from CollectionContact c where c.projectId = :projectId and c.partnerId = :partnerId "
        + "order by c.contactedOn desc, c.createdAt desc, c.contactId desc")
    List<CollectionContact> findOfPartner(@Param("projectId") String projectId, @Param("partnerId") String partnerId);

    /** Those not cancelled, newest first. */
    @Query("select c from CollectionContact c where c.projectId = :projectId and c.cancelledAt is null "
        + "order by c.contactedOn desc, c.createdAt desc, c.contactId desc")
    List<CollectionContact> findLive(@Param("projectId") String projectId);

    Optional<CollectionContact> findByProjectIdAndRequestId(String projectId, String requestId);

    @Query("select c.projectId from CollectionContact c where c.contactId = :id")
    Optional<String> projectOf(@Param("id") String contactId);
}
