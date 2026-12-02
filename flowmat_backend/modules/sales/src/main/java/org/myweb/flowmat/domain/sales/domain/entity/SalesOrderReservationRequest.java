package org.myweb.flowmat.domain.sales.domain.entity;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import java.io.Serializable;
import java.time.OffsetDateTime;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.AllArgsConstructor;
import lombok.Setter;

/** A reservation request already answered (ADR-066 decision 5): the same request id answers the order as it is. */
@Getter
@Setter
@Entity
@Table(name = "sales_order_reservation_request")
@IdClass(SalesOrderReservationRequest.Key.class)
public class SalesOrderReservationRequest {
    @Id
    private String projectId;
    @Id
    private String requestId;
    private String salesOrderId;
    private OffsetDateTime createdAt;

    @Getter
    @Setter
    @NoArgsConstructor
    @AllArgsConstructor
    @EqualsAndHashCode
    public static class Key implements Serializable {
        private String projectId;
        private String requestId;
    }
}
