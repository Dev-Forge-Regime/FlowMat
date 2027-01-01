package org.myweb.flowmat.domain.workflow.editor.api;

import java.nio.charset.StandardCharsets;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.workflow.editor.api.dto.response.DrawingImageResponse;
import org.myweb.flowmat.domain.workflow.editor.application.DrawingImageService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** The files of a drawing's underlays. The drawing's image element names one by its id ({@code geometry.source.id}). */
@RestController
@RequiredArgsConstructor
@RequestMapping("/workflows/{workflowId}/drawing-images")
public class DrawingImageController {

    private final DrawingImageService images;

    @PutMapping(value = "/{imageId}", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ApiResponse<DrawingImageResponse> upload(
        @PathVariable("workflowId") String workflowId,
        @PathVariable("imageId") String imageId,
        @RequestPart("file") MultipartFile file
    ) {
        return ApiResponse.ok(images.upload(workflowId, imageId, file));
    }

    @GetMapping("/{imageId}")
    public ResponseEntity<byte[]> download(
        @PathVariable("workflowId") String workflowId,
        @PathVariable("imageId") String imageId
    ) {
        DrawingImageService.Download file = images.download(workflowId, imageId);
        return ResponseEntity.ok()
            .contentType(MediaType.parseMediaType(file.metadata().contentType()))
            .contentLength(file.bytes().length)
            .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                .filename(file.metadata().fileName(), StandardCharsets.UTF_8).build().toString())
            .header("X-Content-Type-Options", "nosniff")
            .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
            .body(file.bytes());
    }
}
