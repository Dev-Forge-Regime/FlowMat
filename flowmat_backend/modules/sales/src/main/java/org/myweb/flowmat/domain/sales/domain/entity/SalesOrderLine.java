package org.myweb.flowmat.domain.sales.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import lombok.Getter;
import lombok.Setter;

/** One item of a sales order, with the item's code, name and unit as they were (ADR-053 decision 3). */
@Getter
@Setter
@Entity
@Table(name = "sales_order_line")
public class SalesOrderLine {
    @Id
    private String lineId;
    private String salesOrderId;
    private int lineNo;
    private String itemId;
    @Column(length = 50)
    private String itemCode;
    @Column(length = 100)
    private String itemName;
    @Column(length = 30)
    private String unitCode;
    private BigDecimal quantity;
    private BigDecimal unitPrice;
    @Column(length = 500)
    private String note;
}
