package org.myweb.flowmat.domain.workflow.repository;

import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.workflow.domain.entity.ProcessExecutor;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ProcessExecutorRepository extends JpaRepository<ProcessExecutor, String> {
    List<ProcessExecutor> findAllByProcessIdIn(Collection<String> processIds);
}
