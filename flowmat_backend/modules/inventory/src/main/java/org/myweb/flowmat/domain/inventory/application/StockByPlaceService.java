package org.myweb.flowmat.domain.inventory.application;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogStorageQuery;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogStorageQuery.ItemStorage;
import org.myweb.flowmat.domain.inventory.api.dto.response.StockByPlaceResponse;
import org.myweb.flowmat.domain.inventory.repository.InventoryRepository;
import org.myweb.flowmat.domain.inventory.repository.InventoryRepository.PlaceItemRecords;
import org.myweb.flowmat.domain.inventory.repository.StorageLocationRepository;
import org.myweb.flowmat.domain.inventory.repository.StorageLocationRepository.StorageConditionFields;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** What each listed place holds, worked out from records counted by place and item (docs/architecture/adr/ADR-103-list-paging.md). */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class StockByPlaceService {

    private final StorageLocationRepository locations;
    private final InventoryRepository inventories;
    private final CatalogStorageQuery catalog;
    private final ProjectAccess access;

    public StockByPlaceResponse of(String projectId) {
        if (projectId == null || projectId.isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        String project = projectId.trim();
        access.requireProjectReadAccess(project);
        List<StorageConditionFields> all = locations.findStorageConditions(project, "N");
        Map<String, Held> held = new HashMap<>();
        Map<String, StorageConditionFields> byCode = new HashMap<>();
        for (StorageConditionFields place : all) {
            held.put(place.getLocationId(), new Held(place));
            byCode.put(code(place.getLocationCode()), place);
        }
        List<PlaceItemRecords> counted = inventories.heldRecordsByPlaceAndItem(project);
        Map<String, ItemStorage> storage = catalog.findStorage(counted.stream().map(PlaceItemRecords::getItemId).distinct().toList());
        for (PlaceItemRecords row : counted) {
            StorageConditionFields at = byCode.get(code(row.getLocation()));
            if (at == null) {
                continue;
            }
            Set<String> seen = new HashSet<>();
            String condition = null;
            // Up to the outermost place; what is already seen stops a loop in the data.
            for (Held place = held.get(at.getLocationId()); place != null && seen.add(place.of.getLocationId());
                 place = held.get(place.of.getParentLocationId())) {
                place.records += row.getRecords();
                place.items.add(row.getItemId());
                condition = StorageConditionGuard.key(condition) == null ? place.of.getStorageCondition() : condition;
            }
            ItemStorage item = storage.get(row.getItemId());
            String wanted = StorageConditionGuard.key(item == null ? null : item.storageCondition());
            String there = StorageConditionGuard.key(condition);
            if (wanted != null && there != null && !wanted.equals(there)) {
                Held place = held.get(at.getLocationId());
                place.mismatched += row.getRecords();
                place.condition = condition.trim();
                place.wanting.put(row.getItemId(), new StockByPlaceResponse.Item(row.getItemId(), item.itemCode(), item.storageCondition().trim()));
            }
        }
        return new StockByPlaceResponse(all.stream().map(place -> held.get(place.getLocationId()).response()).toList(), unlisted(project, byCode.keySet()));
    }

    private List<String> unlisted(String project, Set<String> listed) {
        // Codes that differ only in case or outer spaces are one place, spelled as it comes first.
        Map<String, String> missing = new TreeMap<>();
        for (String used : inventories.findUsedLocations(project)) {
            if (!used.isBlank() && !listed.contains(code(used))) {
                missing.putIfAbsent(code(used), used.trim());
            }
        }
        return List.copyOf(missing.values());
    }

    private static String code(String location) {
        return location.trim().toLowerCase(Locale.ROOT);
    }

    private static final class Held {
        private final StorageConditionFields of;
        private final Set<String> items = new HashSet<>();
        private final Map<String, StockByPlaceResponse.Item> wanting = new HashMap<>();
        private long records;
        private long mismatched;
        private String condition;

        private Held(StorageConditionFields of) {
            this.of = of;
        }

        private StockByPlaceResponse.Place response() {
            List<StockByPlaceResponse.Item> wanted = new ArrayList<>(wanting.values());
            wanted.sort(Comparator.comparing(StockByPlaceResponse.Item::itemCode).thenComparing(StockByPlaceResponse.Item::itemId));
            return new StockByPlaceResponse.Place(of.getLocationId(), records, items.size(), mismatched, condition, wanted);
        }
    }
}
