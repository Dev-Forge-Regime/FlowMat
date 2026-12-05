package org.myweb.flowmat.domain.billing.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/** 받지 못할 돈을 발행한 매출 전표에서 떼어 낸 것(docs/architecture/adr/ADR-075-bad-debt.md, V162). 원 단위 양수, 취소만 한다. */
@Getter
@Setter
@Entity
@Table(name = "sales_write_off")
public class SalesWriteOff {
    public static final String ISSUED = "issued";
    public static final String CANCELLED = "cancelled";

    @Id
    private String writeOffId;
    private String projectId;
    private String invoiceId;
    @Column(length = 20)
    private String writeOffNumber;
    @Column(length = 20)
    private String status;
    private LocalDate writtenOffOn;
    private String partnerId;
    @Column(length = 100)
    private String partnerName;
    private BigDecimal amount;
    @Column(length = 500)
    private String reason;
    @Column(length = 100)
    private String requestId;
    private String createdBy;
    private OffsetDateTime createdAt;
    private String cancelledBy;
    private OffsetDateTime cancelledAt;
    @Column(length = 500)
    private String cancelReason;

    public boolean issued() {
        return ISSUED.equals(status);
    }
}
