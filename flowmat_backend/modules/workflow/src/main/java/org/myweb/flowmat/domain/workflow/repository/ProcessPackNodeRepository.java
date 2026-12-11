package org.myweb.flowmat.domain.workflow.repository;

import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.workflow.domain.entity.ProcessPackNode;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ProcessPackNodeRepository extends JpaRepository<ProcessPackNode, String> {
    List<ProcessPackNode> findAllByProcessIdIn(Collection<String> processIds);
}
