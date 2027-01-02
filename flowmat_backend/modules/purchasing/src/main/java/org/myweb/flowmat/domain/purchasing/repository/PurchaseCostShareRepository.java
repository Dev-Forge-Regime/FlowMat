package org.myweb.flowmat.domain.purchasing.repository;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseCostShare;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PurchaseCostShareRepository extends JpaRepository<PurchaseCostShare, String> {
    List<PurchaseCostShare> findAllByCostIdIn(Collection<String> costIds);

    /** What each receipt of the project bears of its recorded costs; receipts that bear none are left out. */
    @Query("""
        select s.receiptId as receiptId, sum(s.amount) as amount from PurchaseCostShare s, PurchaseCost c
        where c.costId = s.costId and c.projectId = :projectId and c.status = 'recorded' group by s.receiptId
        """)
    List<Borne> findBorne(@Param("projectId") String projectId);

    interface Borne {
        String getReceiptId();
        BigDecimal getAmount();
    }
}
