package org.myweb.flowmat.domain.project.domain.entity;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import java.io.Serializable;
import java.time.OffsetDateTime;
import lombok.Getter;
import org.hibernate.annotations.Immutable;

/**
 * A product a project has moved out of FlowMat (ADR-124, V200): moved while {@code returnedAt} is empty. FlowMat only reads it;
 * an operator writes it with scripts/product-move/.
 */
@Getter
@Entity
@Immutable
@IdClass(ProjectProductMove.Key.class)
@Table(name = "project_product_move")
public class ProjectProductMove {
    @Id
    private String projectId;
    /** erp, mes or crm. */
    @Id
    private String product;
    private OffsetDateTime movedAt;
    private String movedBy;
    private OffsetDateTime returnedAt;
    private String returnedBy;

    public record Key(String projectId, String product) implements Serializable {
    }
}
