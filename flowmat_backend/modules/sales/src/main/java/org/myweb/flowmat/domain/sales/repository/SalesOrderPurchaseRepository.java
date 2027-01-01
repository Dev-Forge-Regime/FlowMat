package org.myweb.flowmat.domain.sales.repository;

import java.util.List;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderPurchase;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SalesOrderPurchaseRepository extends JpaRepository<SalesOrderPurchase, String> {
    List<SalesOrderPurchase> findAllBySalesOrderId(String salesOrderId);
}
