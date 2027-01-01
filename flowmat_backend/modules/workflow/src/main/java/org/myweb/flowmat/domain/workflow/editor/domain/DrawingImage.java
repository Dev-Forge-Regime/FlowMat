package org.myweb.flowmat.domain.workflow.editor.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.Setter;
import org.myweb.flowmat.global.common.BaseTimeEntity;

@Getter
@Setter
@Entity
@Table(name = "drawing_image")
public class DrawingImage extends BaseTimeEntity {

    @Id
    private String imageId;
    private String projectId;
    /** The drawing the file was uploaded from; who may see the file is decided by its project. */
    private String workflowId;
    private String storageType;
    private String storageKey;
    private String fileName;
    private String contentType;
    private Long sizeBytes;
    private String sha256;
    @Column(name = "created_by")
    private String createdBy;
}
