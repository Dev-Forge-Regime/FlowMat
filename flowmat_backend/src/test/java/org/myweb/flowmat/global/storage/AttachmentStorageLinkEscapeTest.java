package org.myweb.flowmat.global.storage;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.myweb.flowmat.global.config.StorageProperties;
import org.springframework.mock.web.MockMultipartFile;

/**
 * P-7: a symbolic link planted inside the storage root (or used as the root) cannot make local storage
 * write, read or delete a file outside it. Attachments use {@code instructions/<instructionId>/<uuid>.<ext>}.
 */
class AttachmentStorageLinkEscapeTest {
    private static final byte[] SECRET = "outside secret".getBytes(StandardCharsets.UTF_8);
    @TempDir Path temp;
    private Path root;
    private Path outside;
    private LocalStorageService service;

    @BeforeEach
    void setUp() throws IOException {
        root = Files.createDirectories(temp.resolve("storage")).toRealPath();
        outside = Files.createDirectories(temp.resolve("outside")).toRealPath();
        Files.write(outside.resolve("secret.txt"), SECRET);
        var properties = new StorageProperties();
        properties.setUploadDir(root.toString());
        service = new LocalStorageService(properties);
    }

    @Test
    void aLinkedInstructionDirectoryCannotReceiveUploads() throws IOException {
        Files.createDirectories(root.resolve("instructions"));
        Files.createSymbolicLink(root.resolve("instructions").resolve("wi-1"), outside);
        Files.createSymbolicLink(root.resolve("linked"), outside);

        assertThatThrownBy(() -> service.store(file(), "instructions/wi-1")).isInstanceOf(IOException.class);
        assertThatThrownBy(() -> service.store(file(), "linked/instructions/wi-1")).isInstanceOf(IOException.class);
        try (var files = Files.list(outside)) {
            assertThat(files.toList()).containsExactly(outside.resolve("secret.txt"));
        }
    }

    @Test
    void aLinkedStoredFileOrParentCannotBeReadOrDeleted() throws IOException {
        Files.createDirectories(root.resolve("instructions/wi-1"));
        Files.createSymbolicLink(root.resolve("instructions/wi-1/planted.txt"), outside.resolve("secret.txt"));
        Files.createSymbolicLink(root.resolve("instructions/wi-2"), outside);

        for (String key : new String[] {"instructions/wi-1/planted.txt", "instructions/wi-2/secret.txt",
            outside.resolve("secret.txt").toString(), "instructions/../../outside/secret.txt"}) {
            assertThatThrownBy(() -> service.open(key)).as(key).isInstanceOf(IOException.class);
            assertThatThrownBy(() -> service.delete(key)).as(key).isInstanceOf(IOException.class);
        }
        assertThat(Files.readAllBytes(outside.resolve("secret.txt"))).isEqualTo(SECRET);
        assertThat(Files.isSymbolicLink(root.resolve("instructions/wi-1/planted.txt"))).isTrue();
    }

    @Test
    void aLinkedStorageRootIsRefused() throws IOException {
        Path linkedRoot = Files.createSymbolicLink(temp.resolve("linked-root"), outside);
        var properties = new StorageProperties();
        properties.setUploadDir(linkedRoot.toString());
        var linked = new LocalStorageService(properties);

        assertThatThrownBy(() -> linked.store(file(), "instructions/wi-1")).isInstanceOf(IOException.class);
        assertThatThrownBy(() -> linked.open("secret.txt")).isInstanceOf(IOException.class);
        try (var files = Files.list(outside)) {
            assertThat(files.toList()).containsExactly(outside.resolve("secret.txt"));
        }
    }

    private static MockMultipartFile file() {
        return new MockMultipartFile("file", "guide.txt", "text/plain", "guide".getBytes(StandardCharsets.UTF_8));
    }
}
