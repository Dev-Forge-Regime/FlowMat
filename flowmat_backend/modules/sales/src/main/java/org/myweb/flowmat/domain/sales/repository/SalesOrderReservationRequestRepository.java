package org.myweb.flowmat.domain.sales.repository;

import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderReservationRequest;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SalesOrderReservationRequestRepository
    extends JpaRepository<SalesOrderReservationRequest, SalesOrderReservationRequest.Key> {
}
