package org.myweb.flowmat.domain.workflow.editor.application;

import jakarta.persistence.EntityManager;
import java.io.IOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Set;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.workflow.application.WorkflowAccessService;
import org.myweb.flowmat.domain.workflow.domain.entity.Workflow;
import org.myweb.flowmat.domain.workflow.editor.api.dto.response.DrawingImageResponse;
import org.myweb.flowmat.domain.workflow.editor.domain.DrawingImage;
import org.myweb.flowmat.domain.workflow.editor.repository.DrawingImageRepository;
import org.myweb.flowmat.global.config.StorageProperties;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.storage.StorageService;
import org.myweb.flowmat.global.storage.UploadValidation;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.multipart.MultipartFile;

/**
 * The files that a drawing's underlays show. The drawing holds only a file's id; this keeps the file. A file is the
 * project's, so a drawing shows it wherever in the project its element was copied to, and it stays when the element is
 * removed: undo, another drawing and published revisions can still point at it.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class DrawingImageService {

    /** No SVG: it can hold scripts. No PDF until the screen can turn a page into a picture. */
    private static final Set<String> CONTENT_TYPES = Set.of("image/png", "image/jpeg");

    private final DrawingImageRepository images;
    private final WorkflowAccessService workflowAccess;
    private final ProjectAccess access;
    private final StorageService storage;
    private final StorageProperties properties;
    private final EntityManager entityManager;

    public record Download(DrawingImageResponse metadata, byte[] bytes) {
    }

    /** The same id with the same file by the same person answers what was stored, so a lost answer can be asked again. */
    @Transactional
    public DrawingImageResponse upload(String workflowId, String imageId, MultipartFile file) {
        Workflow workflow = workflowAccess.requireWorkflowWriteAccess(workflowId);
        String id = uuid(imageId);
        UploadValidation.File upload;
        try {
            upload = UploadValidation.validate(file, properties);
        } catch (IOException e) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, e.getMessage());
        }
        if (!CONTENT_TYPES.contains(upload.contentType())) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "An underlay must be a PNG or JPEG picture.");
        }
        String actor = access.requireCurrentUserId();
        DrawingImage previous = images.findById(id).orElse(null);
        if (previous != null) {
            if (workflow.getProjectId().equals(previous.getProjectId()) && actor.equals(previous.getCreatedBy())
                && upload.fileName().equals(previous.getFileName())
                && upload.contentType().equals(previous.getContentType())
                && upload.sha256().equals(previous.getSha256())) {
                return response(previous);
            }
            throw new BusinessException(ErrorCode.CONFLICT, "imageId already belongs to a different upload.");
        }
        String key;
        try {
            key = storage.store(file, "drawing-images/" + workflow.getProjectId());
        } catch (IOException e) {
            throw new BusinessException(ErrorCode.INTERNAL_ERROR,
                "File storage is unavailable; retry with the same imageId and file.");
        }
        removeIfRolledBack(key);
        DrawingImage image = new DrawingImage();
        image.setImageId(id);
        image.setProjectId(workflow.getProjectId());
        image.setWorkflowId(workflow.getWorkflowId());
        image.setStorageType(storage.type());
        image.setStorageKey(key);
        image.setFileName(upload.fileName());
        image.setContentType(upload.contentType());
        image.setSizeBytes((long) upload.bytes().length);
        image.setSha256(upload.sha256());
        image.setCreatedBy(actor);
        // Inserted, never merged: of two uploads with one id at once, the second fails instead of taking the row over.
        entityManager.persist(image);
        entityManager.flush();
        return response(image);
    }

    @Transactional(readOnly = true)
    public Download download(String workflowId, String imageId) {
        Workflow workflow = workflowAccess.requireWorkflowReadAccess(workflowId);
        // Another project's file is not found, whoever asks: an id alone opens nothing.
        DrawingImage image = images.findById(uuid(imageId))
            .filter(found -> workflow.getProjectId().equals(found.getProjectId()))
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        if (!storage.type().equals(image.getStorageType())) {
            throw new BusinessException(ErrorCode.INTERNAL_ERROR, "The attachment storage backend is not configured.");
        }
        try (var in = storage.open(image.getStorageKey())) {
            byte[] bytes = in.readNBytes(Math.toIntExact(image.getSizeBytes()) + 1);
            String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
            if (bytes.length != image.getSizeBytes() || !hash.equals(image.getSha256())) {
                throw new IOException("Stored content integrity check failed.");
            }
            return new Download(response(image), bytes);
        } catch (IOException e) {
            throw new BusinessException(ErrorCode.INTERNAL_ERROR, "The underlay's file is unavailable.");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private void removeIfRolledBack(String key) {
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                if (status != STATUS_ROLLED_BACK) {
                    return;
                }
                try {
                    storage.delete(key);
                } catch (IOException e) {
                    log.warn("Underlay upload rollback cleanup failed; inspect unreferenced files.");
                }
            }
        });
    }

    private static String uuid(String id) {
        try {
            if (UUID.fromString(id).toString().equals(id)) {
                return id;
            }
        } catch (IllegalArgumentException e) {
            // rejected below
        }
        throw new BusinessException(ErrorCode.BAD_REQUEST, "imageId must be a canonical UUID.");
    }

    private static DrawingImageResponse response(DrawingImage image) {
        return new DrawingImageResponse(image.getImageId(), image.getFileName(), image.getContentType(),
            image.getSizeBytes(), image.getSha256(), image.getCreatedBy(), image.getCreatedAt());
    }
}
