package org.myweb.flowmat.domain.sales.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.LocalDate;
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
    /** What the customer called the item when this was written (ADR-119); empty when no code was kept. */
    @Column(length = 50)
    private String customerItemCode;
    @Column(length = 100)
    private String customerItemName;
    @Column(length = 30)
    private String unitCode;
    private BigDecimal quantity;
    private BigDecimal unitPrice;
    @Column(length = 500)
    private String note;
    /** This line's own day; empty when it follows the order's (ADR-120). Read {@link #dueOn} for the day it is due. */
    private LocalDate dueDate;

    /** The day the line is due: its own, else the order's; null when neither was agreed. */
    public LocalDate dueOn(SalesOrder order) {
        return dueDate != null ? dueDate : order.getDueDate();
    }
}
