package org.myweb.flowmat.domain.project.repository;

import java.util.List;
import org.myweb.flowmat.domain.project.domain.entity.ProjectProductMove;
import org.springframework.data.repository.Repository;

/** Reads only: an operator writes the marks on the server (ADR-124 decision 1). */
public interface ProjectProductMoveRepository extends Repository<ProjectProductMove, ProjectProductMove.Key> {

    List<ProjectProductMove> findAllByProjectIdAndReturnedAtIsNullOrderByProduct(String projectId);

    List<ProjectProductMove> findAllByProductAndReturnedAtIsNull(String product);
}
