package org.myweb.flowmat.domain.inventory.api.dto.response;

import java.util.List;

/**
 * What the project's places hold (docs/domain/storage-location.md), counting stock records with something on hand or reserved.
 *
 * @param places   every listed place
 * @param unlisted codes stock records name, with or without stock, that the list does not have
 */
public record StockByPlaceResponse(List<Place> places, List<String> unlisted) {

    /**
     * @param records    at the place and at every place inside it
     * @param items      the different items of those records
     * @param mismatched records at the place itself whose item asks for another storage condition (SL2)
     * @param condition  the place's storage condition, its own or the nearest outer one's; null when nothing is mismatched
     * @param wanting    the items of the mismatched records
     */
    public record Place(String locationId, long records, long items, long mismatched, String condition, List<Item> wanting) {
    }

    public record Item(String itemId, String itemCode, String storageCondition) {
    }
}
