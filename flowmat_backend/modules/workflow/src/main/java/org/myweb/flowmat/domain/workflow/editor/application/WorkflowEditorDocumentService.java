package org.myweb.flowmat.domain.workflow.editor.application;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.workflow.application.WorkflowAccessService;
import org.myweb.flowmat.domain.workflow.collab.GraphSyncService;
import org.myweb.flowmat.domain.workflow.collab.dto.GraphChangeMessage;
import org.myweb.flowmat.domain.workflow.domain.entity.Workflow;
import org.myweb.flowmat.domain.workflow.editor.api.dto.request.EditorDocumentSaveRequest;
import org.myweb.flowmat.domain.workflow.editor.api.dto.request.EditorElementChangesRequest;
import org.myweb.flowmat.domain.workflow.editor.api.dto.request.EditorElementRequest;
import org.myweb.flowmat.domain.workflow.editor.api.dto.response.EditorDocumentResponse;
import org.myweb.flowmat.domain.workflow.editor.api.dto.response.EditorElementResponse;
import org.myweb.flowmat.domain.workflow.editor.domain.WorkflowEditorDocument;
import org.myweb.flowmat.domain.workflow.editor.domain.WorkflowEditorElement;
import org.myweb.flowmat.domain.workflow.editor.repository.WorkflowEditorDocumentRepository;
import org.myweb.flowmat.domain.workflow.editor.repository.WorkflowEditorElementRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Transactional
public class WorkflowEditorDocumentService {

    private static final String NOT_DELETED = "N";
    private static final String DELETED = "Y";
    /** Most a drawing holds of layers and fields this server does not know, together. */
    static final int MAX_CARRIED_BYTES = 256 * 1024;
    /** Most a drawing holds in all: its JSON, block definitions and {@link #ELEMENT_BYTES} for each element. */
    static final int MAX_DRAWING_BYTES = 16 * 1024 * 1024;
    /** What an element's fixed fields count for, so that the drawing limit also bounds the number of elements. */
    static final int ELEMENT_BYTES = 200;
    /** Layouts, and dimension styles that change what is written. */
    private static final int LAYOUT_VERSION = 6;

    private final WorkflowEditorDocumentRepository documentRepository;
    private final WorkflowEditorElementRepository elementRepository;
    private final EntityManager entityManager;
    private final ProjectAccess projectAccessService;
    private final WorkflowAccessService workflowAccess;
    private final ObjectMapper objectMapper;
    private final GraphSyncService graphSyncService;

    @Transactional(readOnly = true)
    public EditorDocumentResponse getDocument(String workflowId) {
        Workflow workflow = workflowAccess.requireWorkflowReadAccess(workflowId);
        WorkflowEditorDocument document = documentRepository.findById(workflow.getWorkflowId()).orElse(null);
        List<WorkflowEditorElement> elements = elementRepository
            .findAllByWorkflowIdAndDeletedYnOrderByElementOrderAscCreatedAtAsc(workflow.getWorkflowId(), NOT_DELETED);
        return toDocumentResponse(document, elements);
    }

    public EditorDocumentResponse saveDocument(String workflowId, EditorDocumentSaveRequest request) {
        Workflow workflow = workflowAccess.requireWorkflowWriteAccess(workflowId);
        validateDocument(request);
        // The document row does not exist on its first save. Lock the parent row
        // so concurrent creators serialize before checking expectedVersion.
        entityManager.lock(workflow, LockModeType.PESSIMISTIC_WRITE);
        String userId = projectAccessService.requireCurrentUserId();
        long nonce = System.currentTimeMillis();

        WorkflowEditorDocument document = documentRepository.findByWorkflowIdForUpdate(workflow.getWorkflowId())
            .orElseGet(() -> newDocument(workflow, userId));
        if (request.expectedVersion() != null && request.expectedVersion() != document.getVersion()) {
            throw new BusinessException(
                ErrorCode.CONFLICT,
                "Editor document version " + document.getVersion() + " is current."
            );
        }
        JsonNode units = EditorFields.present(request.units());
        JsonNode drawingScale = EditorFields.present(request.drawingScale());
        JsonNode layers = EditorFields.present(request.layers());
        document.setUnits(units == null ? null : units.textValue());
        document.setDrawingScale(drawingScale == null ? null : drawingScale.doubleValue());
        document.setLayersJson(layers == null ? null : layers.toString());
        document.setBlocksJson(blocksJson(EditorFields.present(request.blocks())));
        // Left out: a screen that does not know layouts saves, and they stay.
        JsonNode layouts = EditorFields.present(request.layouts());
        if (layouts != null) {
            document.setLayoutsJson(layoutsJson(layouts));
        }
        // One number series for the model and the layouts: an id names one element of the drawing.
        Set<String> onLayouts = EditorLayouts.elementIds(readLayouts(document));
        List<String> taken = request.elements().stream().map(item -> item.id().trim()).filter(onLayouts::contains).toList();
        if (!taken.isEmpty()) {
            String message = String.join(", ", taken) + (taken.size() == 1 ? " is" : " are") + " used on a layout.";
            // Its own layouts make a bad request; stored ones it did not send are someone else's work.
            throw new BusinessException(layouts == null ? ErrorCode.CONFLICT : ErrorCode.BAD_REQUEST, message);
        }
        document.setExtraJson(extraJson(request.extra()));
        document.setCameraJson(toJsonOrDefault(request.camera()));
        document.setNextElementSeq(request.nextElementSeq() == null ? request.elements().size() + 1 : request.nextElementSeq());
        document.setUpdatedBy(userId);
        document.setVersion(document.getVersion() + 1);
        document.setVersionNonce(nonce);

        List<WorkflowEditorElement> existing = elementRepository
            .findAllByWorkflowIdAndDeletedYnOrderByElementOrderAscCreatedAtAsc(workflow.getWorkflowId(), NOT_DELETED);
        Map<String, WorkflowEditorElement> existingByElementId = new LinkedHashMap<>();
        for (WorkflowEditorElement element : existing) {
            existingByElementId.put(element.getElementId(), element);
        }

        Set<String> incomingIds = request.elements().stream()
            .map(item -> item.id().trim())
            .collect(java.util.stream.Collectors.toSet());
        List<WorkflowEditorElement> toSave = new ArrayList<>();
        for (WorkflowEditorElement element : existing) {
            if (!incomingIds.contains(element.getElementId())) {
                element.setDeletedYn(DELETED);
                element.setUpdatedBy(userId);
                element.setVersion(element.getVersion() + 1);
                element.setVersionNonce(nonce);
                toSave.add(element);
            }
        }

        List<WorkflowEditorElement> activeElements = new ArrayList<>();
        for (int i = 0; i < request.elements().size(); i++) {
            EditorElementRequest item = request.elements().get(i);
            String elementId = item.id().trim();
            WorkflowEditorElement element = existingByElementId.get(elementId);
            if (element == null) {
                element = newElement(workflow, elementId, userId);
            }
            applyElement(element, workflow, item, i + 1, userId, nonce);
            toSave.add(element);
            activeElements.add(element);
        }
        settle(document, activeElements, true);
        documentRepository.save(document);
        elementRepository.saveAll(toSave);

        activeElements.sort(Comparator.comparing(WorkflowEditorElement::getElementOrder));
        EditorDocumentResponse response = toDocumentResponse(document, activeElements);
        graphSyncService.broadcast(
            GraphChangeMessage.Type.EDITOR_DOCUMENT_UPDATED,
            workflow.getWorkflowId(),
            workflow.getWorkflowId(),
            userId
        );
        return response;
    }

    /**
     * Applies element changes (docs/architecture/adr/ADR-042-drawing-layer-element-changes.md): an addition, a replacement
     * or a deletion each, all or none. A replacement or deletion edited from an older version of its element, a
     * replacement of an element that is gone, or an addition whose id is taken is a conflict, and the whole request is
     * refused with each conflicting element named. Changes to other elements made meanwhile are kept.
     */
    public EditorDocumentResponse applyElementChanges(String workflowId, EditorElementChangesRequest request) {
        Workflow workflow = workflowAccess.requireWorkflowWriteAccess(workflowId);
        if (request == null || request.changes() == null || request.changes().isEmpty()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "changes are required.");
        }
        Map<String, Boolean> touched = new LinkedHashMap<>();
        for (EditorElementChangesRequest.Change change : request.changes()) {
            String id = changeId(change);
            if (touched.put(id, Boolean.TRUE) != null) {
                throw new BusinessException(ErrorCode.BAD_REQUEST, "Change each element once: " + id + ".");
            }
        }
        // The same locks in the same order as a whole save, so the two never interleave.
        entityManager.lock(workflow, LockModeType.PESSIMISTIC_WRITE);
        String userId = projectAccessService.requireCurrentUserId();
        long nonce = System.currentTimeMillis();
        WorkflowEditorDocument document = documentRepository.findByWorkflowIdForUpdate(workflow.getWorkflowId())
            .orElseGet(() -> newDocument(workflow, userId));
        Map<String, WorkflowEditorElement> current = new LinkedHashMap<>();
        for (WorkflowEditorElement element : elementRepository
            .findAllByWorkflowIdAndDeletedYnOrderByElementOrderAscCreatedAtAsc(workflow.getWorkflowId(), NOT_DELETED)) {
            current.put(element.getElementId(), element);
        }

        Set<String> onLayouts = EditorLayouts.elementIds(readLayouts(document));
        List<String> conflicts = new ArrayList<>();
        for (EditorElementChangesRequest.Change change : request.changes()) {
            WorkflowEditorElement element = current.get(changeId(change));
            boolean adding = change.deleteId() == null && change.baseVersion() == null;
            if (adding ? element != null || onLayouts.contains(changeId(change))
                : change.deleteId() != null ? element != null && element.getVersion() != change.baseVersion()
                : element == null || element.getVersion() != change.baseVersion()) {
                conflicts.add(changeId(change));
            }
        }
        if (!conflicts.isEmpty()) {
            throw new BusinessException(ErrorCode.CONFLICT, String.join(", ", conflicts)
                + (conflicts.size() == 1 ? " was" : " were") + " changed by someone else.");
        }

        List<WorkflowEditorElement> toSave = new ArrayList<>();
        int nextOrder = current.values().stream().mapToInt(WorkflowEditorElement::getElementOrder).max().orElse(0) + 1;
        for (EditorElementChangesRequest.Change change : request.changes()) {
            WorkflowEditorElement element = current.get(changeId(change));
            if (change.deleteId() != null) {
                if (element != null) {
                    element.setDeletedYn(DELETED);
                    element.setUpdatedBy(userId);
                    element.setVersion(element.getVersion() + 1);
                    element.setVersionNonce(nonce);
                    toSave.add(element);
                    current.remove(element.getElementId());
                }
                continue;
            }
            if (element == null) {
                element = newElement(workflow, change.element().id(), userId);
            }
            applyElement(element, workflow, change.element(), nextOrder++, userId, nonce);
            toSave.add(element);
            current.put(element.getElementId(), element);
        }
        elementRepository.saveAll(toSave);

        document.setUpdatedBy(userId);
        document.setVersion(document.getVersion() + 1);
        document.setVersionNonce(nonce);
        if (request.nextElementSeq() != null && request.nextElementSeq() > document.getNextElementSeq()) {
            document.setNextElementSeq(request.nextElementSeq());
        }
        // Taking elements away is never refused for size: it is how a drawing over the limit gets back under it.
        settle(document, current.values(), request.changes().stream().anyMatch(change -> change.deleteId() == null));
        documentRepository.save(document);

        List<WorkflowEditorElement> active = new ArrayList<>(current.values());
        active.sort(Comparator.comparing(WorkflowEditorElement::getElementOrder));
        EditorDocumentResponse response = toDocumentResponse(document, active);
        graphSyncService.broadcast(GraphChangeMessage.Type.EDITOR_DOCUMENT_UPDATED, workflow.getWorkflowId(),
            workflow.getWorkflowId(), userId);
        return response;
    }

    /** The element a change is about; a change names exactly one, by its element or by {@code deleteId}. */
    private String changeId(EditorElementChangesRequest.Change change) {
        if (change == null) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "A change is required.");
        }
        boolean deletes = change.deleteId() != null;
        if (deletes == (change.element() != null)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "A change has an element to add or replace, or a deleteId.");
        }
        if (deletes) {
            if (change.deleteId().isBlank()) {
                throw new BusinessException(ErrorCode.BAD_REQUEST, "deleteId is required.");
            }
            if (change.baseVersion() == null) {
                throw new BusinessException(ErrorCode.BAD_REQUEST, "A deletion names the baseVersion it was made from.");
            }
            return change.deleteId().trim();
        }
        validateElement(change.element());
        return change.element().id().trim();
    }

    private WorkflowEditorDocument newDocument(Workflow workflow, String userId) {
        WorkflowEditorDocument document = new WorkflowEditorDocument();
        document.setWorkflowId(workflow.getWorkflowId());
        document.setProjectId(workflow.getProjectId());
        document.setCreatedBy(userId);
        document.setUpdatedBy(userId);
        document.setDeletedYn(NOT_DELETED);
        document.setVersion(0);
        return document;
    }

    private WorkflowEditorElement newElement(Workflow workflow, String elementId, String userId) {
        WorkflowEditorElement element = new WorkflowEditorElement();
        element.setEditorElementId(generateId());
        element.setWorkflowId(workflow.getWorkflowId());
        element.setProjectId(workflow.getProjectId());
        element.setElementId(elementId.trim());
        element.setCreatedBy(userId);
        element.setUpdatedBy(userId);
        element.setDeletedYn(NOT_DELETED);
        element.setVersion(0);
        return element;
    }

    private void applyElement(
        WorkflowEditorElement element,
        Workflow workflow,
        EditorElementRequest request,
        int fallbackOrder,
        String userId,
        long nonce
    ) {
        element.setWorkflowId(workflow.getWorkflowId());
        element.setProjectId(workflow.getProjectId());
        element.setElementId(request.id().trim());
        element.setElementType(normalizeType(request.type()));
        element.setPosX(request.x());
        element.setPosY(request.y());
        element.setWidth(request.width());
        element.setHeight(request.height());
        element.setRotation(request.rotation() == null ? 0d : request.rotation());
        element.setOpacity(request.opacity() == null ? 1d : request.opacity());
        element.setParentElementId(blankToNull(request.parentId()));
        element.setElementOrder(request.order() == null ? fallbackOrder : request.order());
        element.setGeometryJson(toJsonOrDefault(request.geometry()));
        element.setStyleJson(toJsonOrDefault(request.style()));
        element.setLockedYn(Boolean.TRUE.equals(request.locked()) ? "Y" : "N");
        element.setHiddenYn(Boolean.TRUE.equals(request.hidden()) ? "Y" : "N");
        element.setDeletedYn(NOT_DELETED);
        element.setUpdatedBy(userId);
        element.setVersion(element.getVersion() + 1);
        element.setVersionNonce(nonce);
        JsonNode layerId = EditorFields.present(request.layerId());
        JsonNode byLayer = EditorFields.present(request.byLayer());
        element.setLayerId(layerId == null ? null : layerId.textValue());
        element.setByLayerJson(byLayer == null ? null : byLayer.toString());
        element.setExtraJson(extraJson(request.extra()));
    }

    /**
     * The document's version follows its content, whichever way it was changed. What it carries beyond the fixed fields
     * stays within {@link #MAX_CARRIED_BYTES}, and the whole of it within {@link #MAX_DRAWING_BYTES} when {@code grows}.
     */
    private void settle(WorkflowEditorDocument document, Collection<WorkflowEditorElement> elements, boolean grows) {
        JsonNode blocks = readJson(document.getBlocksJson());
        JsonNode styles = readJson(document.getExtraJson()).path("dimensionStyles");
        boolean drafting = document.getUnits() != null || document.getDrawingScale() != null
            || (document.getLayersJson() != null && !readJson(document.getLayersJson()).isEmpty())
            || !blocks.isEmpty() || !styles.isEmpty();
        int version = drafting ? 2 : 1;
        // Older screens would take what only a layout uses for unused, and would not scale or label a measured value.
        Set<String> rewording = rewording(styles);
        Set<String> toleranced = toleranced(styles);
        JsonNode layouts = readLayouts(document);
        if (!layouts.isEmpty()) {
            version = LAYOUT_VERSION;
        }
        for (JsonNode layout : layouts) {
            for (JsonNode part : layout.path("elements")) {
                version = Math.max(version, partVersion(part, toleranced));
            }
        }
        for (JsonNode block : blocks) {
            for (JsonNode part : block.path("elements")) {
                version = Math.max(version, partVersion(part, toleranced));
                if (rewording.contains(part.path("geometry").path("styleId").textValue())
                    || rewords(part.path("type").textValue(), part.path("style"))) {
                    version = Math.max(version, LAYOUT_VERSION);
                }
            }
        }
        long carried = bytes(document.getLayersJson()) + bytes(document.getExtraJson());
        long total = compactBytes(document.getLayersJson()) + compactBytes(document.getBlocksJson())
            + compactBytes(document.getLayoutsJson()) + compactBytes(document.getExtraJson());
        for (WorkflowEditorElement element : elements) {
            version = Math.max(version, EditorElementRules.version(element.getElementType(),
                readJson(element.getGeometryJson()), readJson(element.getStyleJson()), toleranced));
            if (element.getLayerId() != null || element.getByLayerJson() != null
                || EditorElementRules.isDraftingStyle(readJson(element.getStyleJson()))) {
                version = Math.max(version, 2);
            }
            if ((!rewording.isEmpty()
                && rewording.contains(readJson(element.getGeometryJson()).path("styleId").textValue()))
                || rewords(element.getElementType(), readJson(element.getStyleJson()))) {
                version = Math.max(version, LAYOUT_VERSION);
            }
            carried += bytes(element.getExtraJson());
            total += ELEMENT_BYTES + compactBytes(element.getGeometryJson()) + compactBytes(element.getStyleJson())
                + bytes(element.getLayerId()) + compactBytes(element.getByLayerJson()) + compactBytes(element.getExtraJson());
        }
        if (carried > MAX_CARRIED_BYTES) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "The drawing's layers and fields this server does not know take "
                + carried + " bytes; the limit is " + MAX_CARRIED_BYTES + ".");
        }
        if (grows && total > MAX_DRAWING_BYTES) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "The drawing takes " + total + " bytes; the limit is "
                + MAX_DRAWING_BYTES + ".");
        }
        document.setSchemaVersion(version);
    }

    /** The version an element kept as it was sent, in a block or on a layout, needs. */
    private static int partVersion(JsonNode part, Set<String> toleranced) {
        return EditorElementRules.version(part.path("type").textValue(), part.path("geometry"), part.path("style"), toleranced);
    }

    /** The ids of the dimension styles that add a tolerance. */
    private static Set<String> toleranced(JsonNode styles) {
        Set<String> ids = new HashSet<>();
        for (JsonNode style : styles) {
            if (style.hasNonNull("tolerance") && style.path("id").isTextual()) {
                ids.add(style.path("id").textValue());
            }
        }
        return ids;
    }

    /** The ids of the dimension styles that write a value otherwise than it was measured. */
    private static Set<String> rewording(JsonNode styles) {
        Set<String> ids = new HashSet<>();
        for (JsonNode style : styles) {
            if (saysOtherNumbers(style) && style.path("id").isTextual()) {
                ids.add(style.path("id").textValue());
            }
        }
        return ids;
    }

    /**
     * Whether a dimension says a number otherwise than it was measured by its own style. The editor writes these on the
     * dimension too, and leaves them there when its dimension style is removed.
     */
    private static boolean rewords(String type, JsonNode style) {
        return "dimension".equals(type) && saysOtherNumbers(style);
    }

    private static boolean saysOtherNumbers(JsonNode style) {
        return style.has("factor") || style.has("prefix") || style.has("suffix");
    }

    /** The size of stored JSON without the spaces the database puts into it, so that a save and a later one count alike. */
    private int compactBytes(String json) {
        return json == null ? 0 : bytes(readJson(json).toString());
    }

    private static int bytes(String value) {
        return value == null ? 0 : value.getBytes(StandardCharsets.UTF_8).length;
    }

    private static String blocksJson(JsonNode blocks) {
        String json = blocks == null ? null : blocks.toString();
        if (bytes(json) > EditorBlocks.MAX_BYTES) {
            throw EditorFields.bad("blocks take " + bytes(json) + " bytes; the limit is " + EditorBlocks.MAX_BYTES + ".");
        }
        return json;
    }

    /** The stored layouts, none when the drawing has no list of them. */
    private JsonNode readLayouts(WorkflowEditorDocument document) {
        return document.getLayoutsJson() == null ? objectMapper.createArrayNode() : readJson(document.getLayoutsJson());
    }

    /** An empty list is stored as one: it says the layouts were removed, which having none does not. */
    private static String layoutsJson(JsonNode layouts) {
        String json = layouts.toString();
        if (bytes(json) > EditorLayouts.MAX_BYTES) {
            throw EditorFields.bad("layouts take " + bytes(json) + " bytes; the limit is " + EditorLayouts.MAX_BYTES + ".");
        }
        return json;
    }

    private String extraJson(Map<String, JsonNode> extra) {
        if (extra == null || extra.isEmpty()) {
            return null;
        }
        JsonNode node = objectMapper.valueToTree(extra);
        EditorFields.storable(node, "A field this server does not know");
        return node.toString();
    }

    private Map<String, JsonNode> readExtra(String raw) {
        Map<String, JsonNode> extra = new LinkedHashMap<>();
        if (raw != null) {
            readJson(raw).fields().forEachRemaining(field -> extra.put(field.getKey(), field.getValue()));
        }
        return extra;
    }

    private void validateDocument(EditorDocumentSaveRequest request) {
        if (request == null) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "Editor document request is required.");
        }
        int schemaVersion = request.schemaVersion() == null ? 1 : request.schemaVersion();
        if (schemaVersion < 1 || schemaVersion > EditorElementRules.ANNOTATION_VERSION) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "Unsupported editor document schemaVersion.");
        }
        if (request.camera() != null && !request.camera().isObject()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "camera must be a JSON object.");
        }
        if (request.elements() == null) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "elements are required.");
        }
        JsonNode units = EditorFields.present(request.units());
        if (units != null) {
            EditorFields.oneOf(units, "units", "mm", "cm", "m", "in", "ft");
        }
        JsonNode drawingScale = EditorFields.present(request.drawingScale());
        if (drawingScale != null && EditorFields.number(drawingScale, "drawingScale") <= 0) {
            throw EditorFields.bad("drawingScale must be greater than 0.");
        }
        JsonNode layers = EditorFields.present(request.layers());
        if (layers != null) {
            EditorFields.layers(layers);
        }
        JsonNode blocks = EditorFields.present(request.blocks());
        if (blocks != null) {
            EditorBlocks.check(blocks, element -> validateElement(readElement(element)));
        }
        JsonNode layouts = EditorFields.present(request.layouts());
        if (layouts != null) {
            EditorLayouts.check(layouts, element -> validateElement(readElement(element)));
        }

        Map<String, Boolean> ids = new LinkedHashMap<>();
        for (EditorElementRequest element : request.elements()) {
            validateElement(element);
            String id = element.id().trim();
            if (ids.put(id, Boolean.TRUE) != null) {
                throw new BusinessException(ErrorCode.BAD_REQUEST, "Duplicate editor element id.");
            }
        }
    }

    private EditorElementRequest readElement(JsonNode element) {
        try {
            return objectMapper.treeToValue(element, EditorElementRequest.class);
        } catch (JsonProcessingException ex) {
            throw EditorFields.bad("is not an element.");
        }
    }

    private void validateElement(EditorElementRequest element) {
        if (element == null) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "Editor element is required.");
        }
        if (element.id() == null || element.id().isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "element id is required.");
        }
        String type = normalizeType(element.type());
        requireFinite(element.x(), "x");
        requireFinite(element.y(), "y");
        requireFinite(element.width(), "width");
        requireFinite(element.height(), "height");
        if (element.width() < 0 || element.height() < 0) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "Element size must be non-negative.");
        }
        if (element.rotation() != null) requireFinite(element.rotation(), "rotation");
        if (element.opacity() != null) requireFinite(element.opacity(), "opacity");
        if (element.geometry() != null && !element.geometry().isObject()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "geometry must be a JSON object.");
        }
        if (element.style() != null && !element.style().isObject()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "style must be a JSON object.");
        }

        JsonNode layerId = EditorFields.present(element.layerId());
        if (layerId != null) {
            EditorFields.text(layerId, "layerId");
        }
        JsonNode byLayer = EditorFields.present(element.byLayer());
        if (byLayer != null) {
            EditorFields.byLayer(byLayer);
        }
        if (EditorElementRules.isDrafting(type)) {
            EditorFields.storable(element.geometry(), "geometry");
            EditorFields.storable(element.style(), "style");
        }
        EditorElementRules.check(type, element);
    }

    private String normalizeType(String value) {
        if (value == null || value.isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "element type is required.");
        }
        String normalized = value.trim().toLowerCase();
        if (!EditorElementRules.supports(normalized)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "Unsupported editor element type.");
        }
        return normalized;
    }

    private void requireFinite(Double value, String field) {
        if (value == null || !Double.isFinite(value)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, field + " must be a finite number.");
        }
    }

    private EditorDocumentResponse toDocumentResponse(
        WorkflowEditorDocument document,
        List<WorkflowEditorElement> elements
    ) {
        if (document == null) {
            return new EditorDocumentResponse(
                1,
                readJson("{\"x\":0,\"y\":0,\"zoom\":1}"),
                nextElementSeq(elements),
                0,
                0L,
                elements.stream().map(this::toElementResponse).toList()
            );
        }
        return new EditorDocumentResponse(
            document.getSchemaVersion(),
            readJson(document.getCameraJson()),
            document.getNextElementSeq(),
            document.getVersion(),
            document.getVersionNonce(),
            elements.stream().map(this::toElementResponse).toList(),
            document.getUnits(),
            document.getDrawingScale(),
            document.getLayersJson() == null ? null : readJson(document.getLayersJson()),
            document.getBlocksJson() == null ? null : readJson(document.getBlocksJson()),
            document.getLayoutsJson() == null ? null : readJson(document.getLayoutsJson()),
            readExtra(document.getExtraJson())
        );
    }

    private EditorElementResponse toElementResponse(WorkflowEditorElement element) {
        return new EditorElementResponse(
            element.getElementId(),
            element.getElementType(),
            element.getPosX(),
            element.getPosY(),
            element.getWidth(),
            element.getHeight(),
            element.getRotation(),
            element.getOpacity(),
            element.getParentElementId(),
            "Y".equalsIgnoreCase(element.getLockedYn()),
            "Y".equalsIgnoreCase(element.getHiddenYn()),
            element.getElementOrder(),
            readJson(element.getGeometryJson()),
            readJson(element.getStyleJson()),
            element.getVersion(),
            element.getVersionNonce(),
            element.getLayerId(),
            element.getByLayerJson() == null ? null : readJson(element.getByLayerJson()),
            readExtra(element.getExtraJson())
        );
    }

    private int nextElementSeq(List<WorkflowEditorElement> elements) {
        return elements.size() + 1;
    }

    private String blankToNull(String value) {
        if (value == null) return null;
        String normalized = value.trim();
        return normalized.isEmpty() ? null : normalized;
    }

    private String toJsonOrDefault(JsonNode node) {
        return node == null || node.isNull() ? "{}" : node.toString();
    }

    private JsonNode readJson(String raw) {
        if (raw == null || raw.isBlank()) {
            return objectMapper.createObjectNode();
        }
        try {
            return objectMapper.readTree(raw);
        } catch (Exception ex) {
            throw new BusinessException(ErrorCode.INTERNAL_ERROR, "Failed to deserialize editor document JSON.");
        }
    }

    private String generateId() {
        return "ede_" + java.util.UUID.randomUUID().toString().replace("-", "");
    }
}
