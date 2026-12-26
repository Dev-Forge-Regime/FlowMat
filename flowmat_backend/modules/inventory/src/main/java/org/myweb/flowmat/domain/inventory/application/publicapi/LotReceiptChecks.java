package org.myweb.flowmat.domain.inventory.application.publicapi;

import java.util.Map;
import java.util.Set;

/**
 * What a LOT's receipt checks still need (docs/domain/inspection-standard.md), for the LOT list. Quality knows the standards
 * and the inspections and implements this.
 */
public interface LotReceiptChecks {

    /** The project's items with an active check for receipt; no other item's LOT can have one open. */
    Set<String> checkedItems(String projectId);

    /**
     * The LOTs among these with a required check not recorded or a check whose latest result failed.
     *
     * @param itemOfLot the item of each LOT, by LOT id
     */
    Map<String, Open> open(Map<String, String> itemOfLot);

    /**
     * @param missing required checks with no inspection yet
     * @param failed  checks, required or not, whose latest inspection failed
     */
    record Open(int missing, int failed) {
    }
}
