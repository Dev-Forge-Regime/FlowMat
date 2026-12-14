package org.myweb.flowmat.domain.workflow.domain.entity;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/** A draft node made from a domain pack's node type (docs/architecture/adr/ADR-083-domain-pack-format.md). */
@Getter
@Setter
@Entity
@Table(name = "process_pack_node")
public class ProcessPackNode {
    @Id
    private String processId;
    private String packId;
    private String nodeTypeId;
    /** The pack's version when the node was made; publication pins the version it is published with. */
    private String packVersion;
    private String createdBy;
    private OffsetDateTime createdAt;
}
