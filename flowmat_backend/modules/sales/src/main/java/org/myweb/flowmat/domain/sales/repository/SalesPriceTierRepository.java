package org.myweb.flowmat.domain.sales.repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.sales.domain.entity.SalesPriceTier;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface SalesPriceTierRepository extends JpaRepository<SalesPriceTier, String> {
    List<SalesPriceTier> findAllByProjectId(String projectId);

    List<SalesPriceTier> findAllByProjectIdAndPartnerId(String projectId, String partnerId);

    List<SalesPriceTier> findAllByProjectIdAndPartnerIdAndItemId(String projectId, String partnerId, String itemId);

    List<SalesPriceTier> findAllByProjectIdAndPartnerIdAndItemIdIn(String projectId, String partnerId, Collection<String> itemIds);

    /** The row's project, customer and item, read without loading it, so the lock on them is taken before the row is. */
    @Query("select t.projectId as projectId, t.partnerId as partnerId, t.itemId as itemId from SalesPriceTier t where t.tierId = :id")
    Optional<Owner> ownerOf(@Param("id") String tierId);

    interface Owner {
        String getProjectId();

        String getPartnerId();

        String getItemId();
    }
}
