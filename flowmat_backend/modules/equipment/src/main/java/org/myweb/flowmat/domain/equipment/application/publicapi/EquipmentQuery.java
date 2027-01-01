package org.myweb.flowmat.domain.equipment.application.publicapi;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.OptionalInt;

/**
 * Equipment reads for other bounded contexts, apart from {@link CatalogQuery} because equipment belongs to MES and items to ERP
 * (docs/architecture/adr/ADR-081-data-ownership-migration-plan.md decision 1). Add an operation only when a caller needs it.
 */
public interface EquipmentQuery {

    /** The equipment if it exists, is not deleted and belongs to the project. */
    Optional<CatalogEquipmentView> findProjectEquipment(String projectId, String equipmentId);

    /** The project's equipment that is not deleted, newest first. */
    List<CatalogEquipmentView> findProjectEquipments(String projectId);

    /**
     * The equipment's working time in [from, to), with no access check (callers check it); empty when the equipment is
     * gone. The caller keeps the window at most 366 days long.
     */
    Optional<EquipmentWindow> equipmentWindow(String equipmentId, OffsetDateTime from, OffsetDateTime to);

    /**
     * The earliest stretch from {@code from} that holds {@code seconds} of the equipment's available time: its shifts less
     * holidays and downtime, or all the time without a calendar (docs/domain/equipment-schedule.md "계획 기간 제안").
     * Empty when the equipment is gone or the 366 days from {@code from} do not hold that much.
     */
    Optional<EquipmentSlot> earliestSlot(String equipmentId, OffsetDateTime from, long seconds);

    /**
     * The equipment's available time in [from, to) as stretches, earliest first and none overlapping: what
     * {@link #earliestSlot} counts. Empty when the equipment is gone. The caller keeps the window at most 366 days long.
     */
    Optional<List<EquipmentSlot>> availableSlots(String equipmentId, OffsetDateTime from, OffsetDateTime to);

    /** Minutes to change the equipment over from one item to the next, when a changeover rule applies. */
    OptionalInt changeoverMinutes(String equipmentId, String fromItemId, String toItemId);
}
