package org.myweb.flowmat.domain.sales.application;

import java.util.Collection;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.domain.entity.CustomerItemCode;
import org.myweb.flowmat.domain.sales.repository.CustomerItemCodeRepository;
import org.springframework.stereotype.Component;

/** What a customer calls these items now, for a document being written (ADR-119 decision 3); the caller checks the project. */
@Component
@RequiredArgsConstructor
class CustomerCodes {
    private final CustomerItemCodeRepository codes;

    /** By item id; an item the customer has no code for is not in it. */
    Map<String, CustomerItemCode> of(String projectId, String partnerId, Collection<String> itemIds) {
        return itemIds.isEmpty() ? Map.of() : codes.findAllByProjectIdAndPartnerIdAndItemIdIn(projectId, partnerId, itemIds).stream()
            .collect(Collectors.toMap(CustomerItemCode::getItemId, Function.identity()));
    }
}
