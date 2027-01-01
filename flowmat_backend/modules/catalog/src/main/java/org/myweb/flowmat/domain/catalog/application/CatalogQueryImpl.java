package org.myweb.flowmat.domain.catalog.application;

import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import jakarta.persistence.LockTimeoutException;
import jakarta.persistence.PessimisticLockException;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogItemView;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogQuery;
import org.myweb.flowmat.domain.catalog.domain.entity.Item;
import org.myweb.flowmat.domain.catalog.domain.entity.UnitMaster;
import org.myweb.flowmat.domain.catalog.repository.ItemRepository;
import org.myweb.flowmat.domain.catalog.repository.UnitMasterRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class CatalogQueryImpl implements CatalogQuery {

    private static final String NOT_DELETED = "N";

    private final ItemRepository itemRepository;
    private final UnitMasterRepository unitMasterRepository;
    private final EntityManager entities;

    @Override
    public Optional<CatalogItemView> findProjectItem(String projectId, String itemId) {
        return itemRepository.findByItemIdAndDeletedYn(itemId, NOT_DELETED)
            .filter(item -> Objects.equals(projectId, item.getProjectId()))
            .map(item -> view(item, units(List.of(item))));
    }

    @Override
    public Optional<CatalogItemView> findActiveItem(String itemId) {
        return itemRepository.findByItemIdAndDeletedYn(itemId, NOT_DELETED)
            .map(item -> view(item, units(List.of(item))));
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public Optional<CatalogItemView> lockProjectItemForStock(String projectId, String itemId) {
        return lockProjectItem(projectId, itemId, "This item is being changed. Reload and try receiving stock again.");
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public Optional<CatalogItemView> lockProjectItemForReference(String projectId, String itemId) {
        return lockProjectItem(projectId, itemId, "This item is being changed. Reload and try again.");
    }

    private Optional<CatalogItemView> lockProjectItem(String projectId, String itemId, String conflictMessage) {
        Item item = itemRepository.findByItemIdAndDeletedYn(itemId, NOT_DELETED)
            .filter(found -> Objects.equals(projectId, found.getProjectId()))
            .orElse(null);
        if (item == null) return Optional.empty();
        try {
            entities.refresh(item, LockModeType.PESSIMISTIC_READ, Map.of("jakarta.persistence.lock.timeout", 0));
        } catch (LockTimeoutException | PessimisticLockException conflict) {
            throw new BusinessException(ErrorCode.CONFLICT, conflictMessage);
        }
        if (!NOT_DELETED.equals(item.getDeletedYn()) || !Objects.equals(projectId, item.getProjectId()))
            return Optional.empty();
        return Optional.of(view(item, units(List.of(item))));
    }

    @Override
    public boolean isKnownUnitCode(String unitCode) {
        return unitCode != null && unitMasterRepository.findByUnitCodeIgnoreCase(unitCode.trim()).isPresent();
    }

    @Override
    public Optional<String> findUnitType(String unitCode) {
        return unitCode == null ? Optional.empty() : unitMasterRepository.findByUnitCodeIgnoreCase(unitCode).map(UnitMaster::getUnitType);
    }

    @Override
    public Map<String, CatalogItemView> findItems(Collection<String> itemIds) {
        if (itemIds.isEmpty()) {
            // Unlike Map.of(), an empty map answers a lookup of a null id with null, as the collected map does.
            return Collections.emptyMap();
        }
        List<Item> items = itemRepository.findAllById(itemIds);
        Map<String, UnitMaster> units = units(items);
        return items.stream().collect(Collectors.toMap(Item::getItemId, item -> view(item, units)));
    }

    @Override
    public Set<String> findItemIdsByText(String projectId, String text) {
        String pattern = "%" + text.toLowerCase(Locale.ROOT).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
        return Set.copyOf(itemRepository.findIdsByText(projectId, pattern));
    }

    @Override
    public Map<String, CatalogItemView> findActiveItems(Collection<String> itemIds) {
        if (itemIds.isEmpty()) {
            return Collections.emptyMap();
        }
        List<Item> items = itemRepository.findAllById(itemIds).stream()
            .filter(item -> NOT_DELETED.equals(item.getDeletedYn()))
            .toList();
        Map<String, UnitMaster> units = units(items);
        return items.stream().collect(Collectors.toMap(Item::getItemId, item -> view(item, units)));
    }

    @Override
    public List<CatalogItemView> findProjectItems(String projectId) {
        List<Item> items = itemRepository.findAllByProjectIdAndDeletedYnOrderByCreatedAtAsc(projectId, NOT_DELETED);
        Map<String, UnitMaster> units = units(items);
        return items.stream().map(item -> view(item, units)).toList();
    }

    private Map<String, UnitMaster> units(List<Item> items) {
        List<String> unitIds = items.stream().map(Item::getUnitId).filter(Objects::nonNull).distinct().toList();
        return unitIds.isEmpty() ? Map.of() : unitMasterRepository.findAllById(unitIds).stream()
            .collect(Collectors.toMap(UnitMaster::getUnitId, unit -> unit));
    }

    private static CatalogItemView view(Item item, Map<String, UnitMaster> units) {
        UnitMaster unit = item.getUnitId() == null ? null : units.get(item.getUnitId());
        return new CatalogItemView(item.getItemId(), item.getProjectId(), item.getItemCode(), item.getItemName(),
            item.getUnitId(), unit == null ? null : unit.getUnitCode(), unit == null ? null : unit.getUnitType(), item.getUnitCost(),
            item.getLeadTimeDays(), item.getItemStatus(), item.getLotManageYn(), item.getPurchaseUnit(), item.getConversionRate(),
            item.getSafetyStockQty(), item.getLotReleaseRequiredYn());
    }
}
