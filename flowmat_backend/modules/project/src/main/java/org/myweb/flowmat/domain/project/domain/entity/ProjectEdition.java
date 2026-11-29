package org.myweb.flowmat.domain.project.domain.entity;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/** The modules a project turns on (ADR-059, V151); a project with none kept has everything on. */
@Getter
@Setter
@Entity
@Table(name = "project_edition")
public class ProjectEdition {
    @Id
    private String projectId;
    private boolean erpEnabled;
    private boolean mesEnabled;
    private boolean flowEnabled;
    private long version;
    private String updatedBy;
    private OffsetDateTime updatedAt;
}
