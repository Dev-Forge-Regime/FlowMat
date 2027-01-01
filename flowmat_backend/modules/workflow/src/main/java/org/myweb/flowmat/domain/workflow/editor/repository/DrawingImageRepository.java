package org.myweb.flowmat.domain.workflow.editor.repository;

import org.myweb.flowmat.domain.workflow.editor.domain.DrawingImage;
import org.springframework.data.jpa.repository.JpaRepository;

public interface DrawingImageRepository extends JpaRepository<DrawingImage, String> {
}
