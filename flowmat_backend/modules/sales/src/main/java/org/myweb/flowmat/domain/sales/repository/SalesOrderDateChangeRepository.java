package org.myweb.flowmat.domain.sales.repository;

import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderDateChange;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SalesOrderDateChangeRepository extends JpaRepository<SalesOrderDateChange, String> {
    List<SalesOrderDateChange> findAllBySalesOrderIdIn(Collection<String> salesOrderIds);
}
