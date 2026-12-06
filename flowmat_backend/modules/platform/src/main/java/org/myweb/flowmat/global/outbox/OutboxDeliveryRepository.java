package org.myweb.flowmat.global.outbox;

import org.springframework.data.jpa.repository.JpaRepository;

public interface OutboxDeliveryRepository extends JpaRepository<OutboxDelivery, OutboxDelivery.Key> {
}
